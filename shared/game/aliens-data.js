// The Vey: alien types, brain numbers and the nest pack adapter (P2.1). All tunables live here;
// logic is in systems/aliens.js and alien-brain.js. See docs/DESIGN.md §7.1 and the aliens
// contract in docs/ARCHITECTURE.md (protocol table).

/** The alien "team" number: neither faction (0 and 1). Aliens attack both. */
export const ALIEN_TEAM = 2;

/** Type ids; the index is the type number on the wire. */
export const ALIEN_TYPES = ['skitter', 'spitter', 'carapace', 'broodmother', 'tyrant', 'warden', 'sporecap', 'gloomtoad', 'gravelmaw', 'hoarfur'];

/**
 * Per type:
 *   hp, speed (m/s at full pace), radius/height (hitbox cylinder, feet at pos), step (collision step)
 *   aggro  distance (m, to the target's edge) at which a target is noticed; leash: how far from home it chases
 *   melee  { range, dmg, cooldown, structMul }  (range from body edge to the target's edge)
 *   spit   { range, keepMin, keepMax, speed (horizontal m/s), gravity, dmg, splash, structMul, cooldown, hitRadius, settle }
 *          settle: seconds it must stand still before it can spit (the ranged rule of DESIGN §17.2; COMBAT.movingSpeed is "moving")
 *   stunImmune  a Stagger (melee.stagger) does not hold it
 *   front  damage multiplier for hits from the front (Carapace: -60%), frontDot: cosine of the frontal arc
 *   brood  { every, everyAlert, cap, child, spread } (Broodmother)
 *   perch  height of the hit box in a nest, by nest kind; `height` stays for one spawned outside a nest
 *   defense  DEF against attack rolls (combat-data.js; higher = harder to hit)
 *   xp     value for the alien XP system (P2.4)
 *   brain  id of a per-type brain (the Tyrant: shared/game/tyrant.js)
 */
export const ALIENS = {
  skitter: {
    name: 'Skitter', hp: 32, speed: 11, radius: 0.55, height: 1.0, step: 0.8,
    aggro: 20, leash: 80,
    melee: { range: 0.9, dmg: 2, cooldown: 0.65, structMul: 3.6 },
    defense: 5,
    xp: 4,
  },
  spitter: {
    name: 'Spitter', hp: 60, speed: 7.5, radius: 0.8, height: 1.7, step: 0.8,
    aggro: 26, leash: 85,
    spit: { range: 38, keepMin: 14, keepMax: 28, speed: 22, gravity: 16, dmg: 4, splash: 3, structMul: 6, cooldown: 2.4, hitRadius: 1.3, settle: 0.5 },
    defense: 2,
    xp: 8,
  },
  carapace: {
    name: 'Carapace', hp: 200, speed: 5.6, radius: 1.3, height: 2.8, step: 1.1,
    aggro: 18, leash: 75,
    melee: { range: 1.6, dmg: 5, cooldown: 1.5, structMul: 15 },
    front: 0.4, frontDot: 0.5,
    defense: 0,
    xp: 20,
  },
  broodmother: {
    name: 'Broodmother', hp: 480, speed: 0, radius: 2.6, height: 3.4, step: 1,
    aggro: 40, leash: 0,
    perch: { home: 6.6, flank: 8.8 },   // she stands in the mouth of her hive: how high her head is there, by nest kind (hit box and aim)
    brood: { every: 20, everyAlert: 14, cap: 3, child: 'skitter', spread: 5 },
    defense: -4,
    xp: 40,
  },
  tyrant: {
    name: 'Hive Tyrant', hp: 4500, speed: 4.5, radius: 2.4, height: 5, step: 1.6,
    aggro: 12, leash: 45, // it leaves passers-by alone: the centre field is near its lair
    melee: { range: 2.6, dmg: 36, cooldown: 2, structMul: 5 },
    stunImmune: true,
    brain: 'tyrant',   // a per-type brain in shared/game/tyrant.js (tuning in TYRANT below)
    defense: -2,
    xp: 150,
  },
  // The camp boss of the Brood camps (N.5, systems/camps.js, numbers in ../camps-data.js): a heavy melee Vey, far
  // above a Carapace, far below the Tyrant. aggro is its quiet zone (the camps system raises it when it is hurt).
  warden: {
    name: 'Brood Warden', hp: 550, speed: 4.8, radius: 1.9, height: 3.6, step: 1.3,
    aggro: 16, leash: 70,
    melee: { range: 2.2, dmg: 38, cooldown: 1.7, structMul: 2.4 },
    defense: 0,
    xp: 60,
  },
};

// ---- Camp creatures (Q.7b, DESIGN §17.5): the wild beasts of the Brood camps, distinct from the Vey of the nests. Each one
// copies the numbers of the Vey it replaced (hp, damage, speed, timings, hit box, aggro, leash, defense, xp, spit) so camp
// balance is unchanged: only the name, the model (client/src/creature-models-data.js) and `camp` differ. `stands` names that
// Vey type; tests/camp-creatures.test.js keeps the two in step. They are alien types (same brain, wire and loot paths), but the
// nests never use them, and `camp: true` is what the HUD and the bots read to tell a camp creature from a Vey.
const campBeast = (stands, over) => ({ ...ALIENS[stands], ...over, camp: true, stands });
Object.assign(ALIENS, {
  sporecap: campBeast('skitter', { name: 'Sporecap' }),          // small fast biter: a spined fungus-beast that scuttles out of the grass
  gloomtoad: campBeast('spitter', { name: 'Gloomtoad' }),        // ranged: a dusk-yellow toad that lobs gouts of marsh venom
  gravelmaw: campBeast('carapace', { name: 'Gravelmaw' }),       // heavy melee: a stone-toothed brute that digs in and shrugs off blows
  hoarfur: campBeast('warden', { name: 'Hoarfur' }),             // the camp boss: an ancient shaggy alpha that rules the camp
});
/** The camp creature types (camps-data.js `mix` and `boss` draw from these). */
export const CAMP_TYPES = Object.keys(ALIENS).filter((k) => ALIENS[k].camp);

/** The Hive Tyrant (P2.6, shared/game/tyrant.js): the lair boss. Damage numbers × the alien's threat scale. */
export const TYRANT = {
  wakeThreat: 4,                    // sleeps (untargetable, still) until match.threat reaches this
  threatScale: 0.1,                 // hp and damage × (1 + this × (threat - 1)), fixed when it wakes
  wakeMsg: 'The Hive Tyrant has awoken in the lair!',
  deathMsg: 'The Hive Tyrant is slain! Its loot lies at the lair.',
  slam: {
    trigger: 7, windup: 1.3, cooldown: 7,   // starts within trigger m of its target (edge), then telegraphs for windup s
    dmg: 45, splash: 9, structMul: 2.7,    // blast numbers (match.blast: knock-back is built in)
  },
  summon: {
    every: 15, count: 3, cap: 9, child: 'skitter', spread: 4,   // while fighting; cap = live summoned kids
  },
  enrage: {
    hpFrac: 0.3, speedMul: 1.3, cooldownMul: 0.7, damageMul: 1.25, summonMul: 0.6,   // below hpFrac of max hp
  },
  loot: { tier: 4, ttl: 600, seedXor: 0x7a47a47 },  // guaranteed crate at the body (seconds it stays; null = forever)
};

/** Brain and system numbers shared by every type. */
export const BRAIN = {
  thinkMin: 0.25, thinkMax: 0.45,   // seconds between decisions (staggered per alien)
  thinkFar: 1.2,                    // decision interval when no soldier is within farRange
  farRange: 160,                    // m: aliens farther than this from every soldier doze
  structPenalty: 1.5,               // a structure or deployed wall counts as this much farther than a soldier
  wallHold: 3,                      // s an alien held up by a wall stays on it before looking again
  guardRadius: 9,                   // m: idle roaming around the home point
  roamEvery: [3, 7],                // s between roam moves
  roamSpeed: 0.4,                   // fraction of full speed while roaming
  directRange: 60,                  // m: closer than this to the target, steer straight at it (a field costs ~30 ms to build)
  fieldsPerTick: 1,                 // flow fields the aliens may build or rebuild per tick (perf)
  navSnap: 30,                      // m: far-chase flow-field goals snap to this grid (shares fields)
  returnArrive: 6,                  // m from home: the return ends
  returnHeal: 0.12,                 // fraction of max hp per second regained while returning / at home
  accel: 10,                        // velocity smoothing (1/s)
  turn: 9,                          // yaw smoothing (1/s)
  strafeEvery: [1.2, 2.8],          // s: spitter strafe direction flips
  settleLead: 0.5,                  // s: a spitter stops this long before its settle time starts (it has to be still to spit)
  provokeRange: 1.6,                // a hit by someone within aggro × this makes it attack them
  alarmEvery: 2,                    // s between nest alarms
  alarmRange: 14,                   // m: nest mates that join in
  arenaMargin: 40,                  // m kept from the arena edge
  marchArrive: 14,                  // m: a marching alien (raid) has arrived and starts guarding there
};

/**
 * Retaliation leash (A.5, owner decision 2026-12-14) for nest packs, the centre lair included (camps: CAMPS.retaliate in
 * camps-data.js). When a pack member, its Broodmother or the Tyrant takes damage from a soldier standing beyond the hit
 * creature's leash (measured from the nest centre), the pack's awake or provoked creatures chase that soldier past their
 * leash, as far as the soldier's distance from the nest + `margin` m (never past `maxRange` m), until `window` s after the
 * last such hit. Meanwhile they don't turn home. They go home when the shooter dies, stands farther than that range or
 * stops hitting for `window` s (long enough for a Skitter to cross a Rail Lance's 120 m). Such a hit (a kill too) also
 * provokes the idle mates within `wake` m of the hit creature at once (the gated nest call waits and would find the fight
 * gone). maxRange covers a Rail Lance shot at a creature standing on the longest leash (95 + 120 m). `slack`: m past the
 * range a retaliating creature may stray before it gives up.
 */
export const RETALIATE = { margin: 15, window: 12, maxRange: 220, wake: 5, slack: 6 };

export const ALIEN_SYSTEM = {
  threatScale: 0.05,                // hp and damage × (1 + this × (threat - 1))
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

// ---- nest packs: owned by nests.js (P2.2); re-exported here so the aliens code has one import point.
import { NESTS, nestPack } from './nests.js';
export { nestPack };
export const NEST_REGROW = NESTS.regrowSeconds;
