// Brood camps (DESIGN §17.5, roadmap N.5): every tunable number for the small Vey camps scattered over the open land.
// shared/game/systems/camps.js holds only logic; the client draws markers and the boss's reflect aura from the same data.
//
// A camp is 4 to 8 small Vey in a ring around one camp boss (the Brood Warden, a type in aliens-data.js). Sites come
// from the map seed in point-reflected pairs (a site and its mirror through the centre), so neither team gains.
// Owner rule: while any small mob lives the boss reflects a share of the damage it takes
// (reflect = base x alive mobs / starting mobs), so clearing the ring comes first.

export const CAMPS = {
  seedSalt: 0xca3b5e,              // XOR-ed into the map seed for the site, mix and loot streams
  // Number of camps: mirrored pairs = clamp(round(arena radius / radiusPerPair), min, max) -> 6 to 10 camps.
  pairs: { radiusPerPair: 130, min: 3, max: 5 },
  outpostPairs: 2,                 // up to this many pairs stand in the surround of an abandoned outpost (V.2d), the rest in open ground
  // Placement limits (metres). Sites are tried at random in team 0's half of the map's (u, v) frame; the mirror must fit too.
  place: {
    u: [-235, -25], v: [-235, 235], // where a team-0 site may be drawn (u < 0 is team 0's side)
    tries: 400,
    baseMin: 150,                  // from a stronghold (territory is 75; nests keep 100)
    wellMin: 50,
    nestMin: 75,
    supplyMin: 45,
    outpostMin: 32,                // from an outpost's centre (open ground): its compound is 18 m across
    campMin: 95,                   // between camps
    pairMin: 120,                  // between the two halves of a pair
    edgeMargin: 80,                // from the arena edge
    maxSlope: 5,                   // height spread over the camp's ground (ring radius + 2)
    minAboveSea: 1.5,
    outpostRing: [32, 42],         // distance from an outpost's centre for an outpost-surround camp
  },
  ring: { radius: 7.5, jitter: 1.0 }, // small mobs stand this far from the boss
  // Composition. Mobs = clamp(base + floor(perThreat x (threat - 1)), ..., max); each mob is drawn from the mix
  // (an entry applies from minThreat; at most `cap` of one type per camp).
  mobs: { base: 4, perThreat: 0.5, max: 8 },
  mix: [
    { type: 'skitter', weight: 5 },
    { type: 'spitter', weight: 3 },
    { type: 'carapace', weight: 1.6, minThreat: 4, cap: 2 },
  ],
  boss: 'warden',                  // ALIENS key of the camp boss
  respawnSeconds: 420,             // a cleared camp (boss and ring dead) fills again after this long
  respawnClear: 35,                // m: it waits while a soldier stands this close to the site
  // Aggro (metres to the target's edge) and leash. Small mobs aggro one by one; the boss only when hurt, when half the
  // ring is dead (while the fight lasts), or when someone walks into its zone.
  aggro: { skitter: 22, spitter: 30, carapace: 18, bossZone: 16, bossProvoked: 75 },
  leash: { mob: 50, boss: 55 },    // m from the camp: a mob farther out walks back and re-forms (the boss uses its type's leash)
  halfRing: 0.5,                   // the boss joins in once this share of the ring is dead
  provokeSeconds: 12,              // the boss stays provoked this long after the last hit it took or fight in the ring
  tickEvery: 0.25,                 // s between camp checks (leash, boss aggro, respawn)
  // Boss damage reflect (owner rule). reflected = incoming damage x reflect(alive, start), capped per hit.
  reflect: {
    base: 0.6,                     // share of damage returned at a full ring
    maxHpFrac: 0.3,                // one reflected hit never takes more than this share of the victim's max hp ...
    maxPerHit: 90,                 // ... or this many hit points, and never leaves it below 1 hp
  },
  // Loot: crates through match.inventory.spawnCrate, items from items.js rollItem, seeded per camp and kill index.
  loot: {
    seedXor: 0x100715,
    ttl: 300,                      // seconds a camp crate lies there
    mob: { chance: 0.1, tierWeights: [88, 12, 0, 0, 0] },                       // per small-mob kill: cheap, mostly Tier 1
    boss: {
      chance: 0.4, tierWeights: [0, 0, 88, 12, 0],                              // a CHANCE at Tier 3, rarely Tier 4
      common: { tierWeights: [35, 65, 0, 0, 0] },                               // plus a better Tier 1-2 item every time
    },
  },
};

/** Reflect share (0..base) of a camp boss with `alive` of `start` small mobs left: exactly 0 with none. */
export function reflectFraction(alive, start, base = CAMPS.reflect.base) {
  if (!(start > 0) || !(alive > 0)) return 0;
  return base * Math.min(1, alive / start);
}

/** Number of mirrored camp pairs for an arena radius. */
export function campPairs(radius) {
  const P = CAMPS.pairs;
  return Math.max(P.min, Math.min(P.max, Math.round(radius / P.radiusPerPair)));
}

/** Small mobs a camp starts with at a threat level. */
export function mobCount(threat = 1) {
  const M = CAMPS.mobs;
  const t = Math.max(1, Math.floor(Number.isFinite(threat) ? threat : 1));
  return Math.min(M.max, M.base + Math.floor(M.perThreat * (t - 1)));
}

/** The mix entries usable at a threat level. */
export function mixAt(threat = 1) {
  return CAMPS.mix.filter((e) => !e.minThreat || threat >= e.minThreat);
}
