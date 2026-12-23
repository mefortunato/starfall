// Pets (docs/DESIGN.md §17.1, work package N.1b). Every number of the pet system (shared/game/systems/pets.js)
// lives here: the two creatures, the AI and command tunables, the texts. Names and numbers are original.
//
// A pet is a match entity (match.addEntity) owned by a soldier of a pet profession (Beastcaller: a beast;
// Dronewright: a drone), one per owner. Its wire id is 'k<n>'.

/** Pet kinds in wire order (the index is the kind number in snapshots). */
export const PET_KINDS = ['beast', 'drone'];

/** Pet modes in wire order. assist: attacks the owner's target or what attacks the owner; guard: holds a point and
 *  attacks what comes close; follow: just follows, never attacks. */
export const PET_MODES = ['assist', 'guard', 'follow'];

/** The kind each pet profession summons. */
export const PET_OF_PROFESSION = { beastcaller: 'beast', dronewright: 'drone' };

/**
 * Per kind:
 *   name, hp, speed (m/s), radius/height (hitbox cylinder, feet at pos), step (collision step), defense (DEF against
 *   attack rolls), weapon (the id damage is reported with), flying + hover (a drone floats `hover` m above the ground
 *   and ignores solids), guardAggro (m: what guard mode attacks around the pet), followDist (m kept from the owner).
 *   melee { range (edge to edge), dmg [min, max], cooldown }       the beast
 *   ranged { range, dmg [min, max], cooldown, keepMin, keepMax }   the drone: holds between keepMin and keepMax from its target.
 *          The ranged settle rule (DESIGN §17.2, COMBAT.rangedSettle) does not apply to it by design: it hovers and fires while moving
 *          (N.2a decision; the Ridgeback is melee)
 *   repair { amount, every, range, below }                         the drone mends its owner under `below` of max hp
 */
export const PETS = {
  beast: {
    name: 'Ridgeback', hp: 340, speed: 10.5, radius: 0.75, height: 1.3, step: 0.9, defense: 3, weapon: 'beast',
    guardAggro: 16, followDist: 3.5,
    melee: { range: 1.2, dmg: [15, 21], cooldown: 0.9 },
  },
  drone: {
    name: 'Wisp Drone', hp: 95, speed: 12, radius: 0.5, height: 0.8, step: 0, defense: 9, weapon: 'drone',
    flying: true, hover: 3, guardAggro: 22, followDist: 4,
    ranged: { range: 24, dmg: [6, 9], cooldown: 0.5, keepMin: 9, keepMax: 18 },
    repair: { amount: 6, every: 1.5, range: 16, below: 0.9 },
  },
};

/**
 * With the profession extras on (DESIGN §17.20) a pet comes with its owner's rank and grows with it: these fields replace the ones
 * above when it is called. soldiers: x damage to soldiers. size: x the drawn model. stunned: s it reels after biting into a timed guard.
 */
export const PET_RANKS = {
  beast: [
    { name: 'Young Ridgeback', hp: 200, soldiers: 0.15, size: 0.75, radius: 0.6, height: 1, stunned: 1.6 },
    { name: 'Ridgeback', hp: 260, soldiers: 0.095, size: 0.88, radius: 0.68, height: 1.15, stunned: 1.6 },
    { name: 'Great Ridgeback', hp: 340, soldiers: 0.125, size: 1, stunned: 1.6 },
  ],
  drone: [
    { hp: 95, soldiers: 0.15, hover: 1.5, repair: { amount: 0.8, every: 1.5, range: 16, below: 0.9 } },
    { hp: 110, soldiers: 0.12, hover: 1.5, repair: { amount: 1.2, every: 1.5, range: 16, below: 0.9 } },
    { hp: 125, soldiers: 0.16, hover: 1.5, repair: { amount: 1.4, every: 1.5, range: 16, below: 0.9 }, rig: { range: 55, every: 3.4, dmg: 210 } },   // rig: the siege launcher it carries, for structures only
  ],
};

export const PET_SYSTEM = {
  maxPerOwner: 1,            // active pets per owner: a new summon replaces the old one
  deathCooldown: 45,         // s before an owner whose pet was killed can summon again (the action cooldown runs on top)
  spawnDistance: 2.5,        // m in front of the owner
  thinkEvery: 0.25,          // s between decisions
  assistRange: 45,           // m from the owner within which an assisting pet chases a target
  retaliateWindow: 6,        // s a pet remembers who hit it (or its owner)
  orderTime: 20,             // s an "attack my target" order lasts
  orderRange: 60,            // m from the owner within which a target may be ordered
  guardLeash: 24,            // m from its guard point a guarding pet chases
  guardArrive: 3,            // m from the point at which a guarding pet stops
  followSlack: 1.5,          // m beyond followDist before a following pet starts walking
  catchUpDist: 12,           // m from the owner beyond which it hurries
  catchUpMul: 1.35,
  teleportDist: 70,          // m from the owner at which it blinks to the owner's side (not while guarding)
  teleportCooldown: 8,       // s
  stuckTime: 3,              // s of no progress while it wants to move before it blinks to the owner
  directRange: 40,           // m: farther than this a beast follows a nav flow field, closer it steers straight
  navSnap: 30,               // m: flow-field goals snap to this grid (shared fields)
  accel: 10, turn: 10,       // velocity and yaw smoothing (1/s)
  arenaMargin: 40,           // m kept from the arena edge
  hurtAnim: 0.3, attackAnim: 0.35, // s the hurt and attack animations show
  killCredits: 25,           // credits to a soldier who kills an enemy pet (never to a commander)
  snapshotRange: 220,        // m: pets farther than this from a soldier are left out of its snapshot (commanders get all)
  // Aliens next to a pet may hit it back (the alien brain only knows soldiers and structures).
  alien: { dmgMul: 0.7, spitRange: 18 },
  contactEvery: 0.2,         // s between the contact checks of aliens against pets
};

export const PET_ERRORS = {
  rank: 'Your profession\'s first rank opens this (level 3 and an Armory).',
  notPet: 'Your profession has no companion.',
  dead: 'You cannot call a companion now.',
  recovering: 'Your companion is still recovering.',
  none: 'You have no companion.',
  badTarget: 'That cannot be attacked.',
  range: 'Too far away to order an attack.',
  unknown: 'Unknown order.',
};
