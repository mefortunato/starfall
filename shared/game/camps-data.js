// Brood camps (DESIGN §17.5, roadmap N.5): every tunable number for the small Vey camps scattered over the open land.
// shared/game/systems/camps.js holds only logic; the client draws markers and the boss's reflect aura from the same data.
//
// A camp is 4 or 5 small creatures in a ring around one camp boss (Hoarfur, a camp creature type in aliens-data.js, Q.7b). Sites come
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
    fieldMin: 62,                  // from a Control Field (P3.1): its clearing reaches 43 m, a ring 10 m
    edgeMargin: 80,                // from the arena edge
    maxSlope: 5,                   // height spread over the camp's ground (ring radius + 2)
    minAboveSea: 1.5,
    outpostRing: [32, 42],         // distance from an outpost's centre for an outpost-surround camp
  },
  ring: { radius: 7.5, jitter: 1.0 }, // small mobs stand this far from the boss
  // Composition. Mobs = clamp(base + floor(perThreat x (threat - 1)), ..., max); each mob is drawn from the mix
  // (an entry applies from minThreat; at most `cap` of one type per camp).
  mobs: { base: 4, perThreat: 0.25, max: 5 },
  mix: [
    { type: 'sporecap', weight: 5 },
    { type: 'gloomtoad', weight: 3 },
    { type: 'gravelmaw', weight: 1.6, minThreat: 4, cap: 2 },
  ],
  boss: 'hoarfur',                 // ALIENS key of the camp boss
  respawnSeconds: 240,             // a cleared camp (boss and ring dead) fills again after this long (G.6: 420 -> 240 s)
  respawnClear: 35,                // m: it waits while a soldier stands this close to the site
  // Camp tiers (G.6): outpost camps are tier 2; open-land camps far from both bases are tier 3.
  tiers: {
    outpost: 2,
    tier2Dist: 185,
    tier3Dist: 235,
    threatBonus: { 1: 0, 2: 1, 3: 2 },
    tierShift: { 1: 0, 2: 0.35, 3: 0.7 }, // share of each tier's weight shifted up one tier
  },
  // Camp signature (G.6): each camp gets a seeded armor family and two favoured pieces (mirrored per pair).
  signature: {
    seedXor: 0x51a700,
    pieces: 2,
    familyChance: 0.55,
    pieceChance: 0.65,
  },
  // Clear streak (G.6): consecutive clears by the same team raise the boss's Tier 3+ chance, reset when the other team clears it.
  streak: {
    step: 0.1,
    maxSteps: 4,
  },
  // Aggro (metres to the target's edge) and leash. Small mobs aggro one by one; the boss only when hurt, when half the
  // ring is dead (while the fight lasts), or when someone walks into its zone.
  aggro: { sporecap: 14, gloomtoad: 20, gravelmaw: 12, bossZone: 12, bossProvoked: 75 },
  leash: { mob: 50, boss: 55 },    // m from the camp: a mob farther out walks back and re-forms (the boss uses its type's leash)
  // Assist (N.5c): a ring mob hit by a soldier while NOT lured and still at the ring (within `atRing` m of the camp centre)
  // calls the ring mates within `radius` m of it onto the attacker after `delay` s, and (boss: true) provokes the boss, so
  // shooting into a ring brings the camp; the Lure (below) pulls one without it, and a mob fought away from the ring calls no one.
  assist: { radius: 5, delay: 0.6, atRing: 18, boss: false, hold: 6 }, // hold: s a called mate keeps the attacker as its target
  evade: true,                     // N.5c: a camp creature walking home after its leash (not a lured one) takes no damage
  // Retaliation leash (A.5; the rule is in aliens-data.js RETALIATE): a camp creature or the boss hit by a soldier beyond
  // its camp leash (`leash` above, from the camp centre) brings the camp's awake or provoked creatures after the shooter,
  // as far as the shooter's distance + margin (at most maxRange) for `window` s after the last such hit, with no evade.
  // wake: m round the creature hit (or killed) from afar within which its idle ring mates (and the boss) are provoked.
  retaliate: { margin: 15, window: 12, maxRange: 220, wake: 5, slack: 6 },
  halfRing: 1,                   // the boss joins in once this share of the ring is dead
  provokeSeconds: 12,              // the boss stays provoked this long after the last hit it took or fight in the ring
  tickEvery: 0.25,                 // s between camp checks (leash, boss aggro, respawn)
  // Boss damage reflect (owner rule). reflected = incoming damage x reflect(alive, start), capped per hit.
  reflect: {
    base: 0.6,                     // share of damage returned at a full ring
    maxHpFrac: 0.3,                // one reflected hit never takes more than this share of the victim's max hp ...
    maxPerHit: 90,                 // ... or this many hit points, and never leaves it below 1 hp
  },
  // Camps are the gear source, nests the alien XP source (DESIGN §17.12): a camp kill (mob or boss) gives this share of
  // its type's team alien XP (the alienXp hook in systems/camps.js). 0 = none.
  axp: 0,
  // Lure (N.5c, DESIGN §17.11): a free action of every soldier that pulls ONE camp mob (or nest pack member, the same rules;
  // nest numbers in nests.js NESTS.lure) at range. Logic: systems/lure.js; the action record is LURE_ACTION below.
  lure: {
    range: 45,                     // m (to the mob's edge, the actions engine's range check) with line of sight
    cooldown: 10,                  // s between lures
    holdSeconds: 9,                // s the mob is forced onto the caster; after that it uses normal aggro
    busyRange: 25,                 // m: refused while a mob you lured is alive this close to you
    dropRange: 72,                 // m from the mob's slot: the caster farther out (or dead) and the mob walks back home
    provokeRadius: 22,             // m from the boss: a lured mob fought (or killed) farther out does not wake the camp boss
    splashAlert: { radius: 6, chance: 0.25 }, // a lure may wake the nearest idle neighbour this close to the pulled mob
    seedXor: 0x10e5a1,             // XOR-ed into the match seed for the splash rolls
  },
  // Loot: crates through match.inventory.spawnCrate, items from items.js rollItem, seeded per camp and kill index.
  loot: {
    seedXor: 0x100715,
    ttl: 300,                      // seconds a camp crate lies there
    kindWeights: { armor: 48, implant: 16, mod: 16, program: 8, utility: 8, module: 4 }, // G.6: armor-weighted
    mob: { chance: 0.45, tierWeights: [82, 18, 0, 0, 0] },                       // G.5: 35% drop chance, mostly Tier 1
    boss: {
      chance: 0.5, tierWeights: [0, 0, 88, 12, 0],                              // a CHANCE at Tier 3, rarely Tier 4 (rises with streak)
      common: { tierWeights: [35, 65, 0, 0, 0] },                               // always 1 Tier 1-2 item ...
      uncommon: { tierWeights: [0, 65, 35, 0, 0] },                             // ... plus 1 Tier 2-3 item every time
    },
  },
};

/** The Lure action record (C.2 action engine; the client action bar reads ACTION_LIST). kind 'basic': every soldier has it. */
export const LURE_ID = 'basic.lure';
export const ACTION_LIST = [{
  id: LURE_ID, name: 'Lure', kind: 'basic', icon: 'lure', target: 'any', range: CAMPS.lure.range, los: true,
  cooldown: CAMPS.lure.cooldown, gcd: true,
  desc: `Pull one Vey from a Brood camp or a home or flank nest (your aim, within ${CAMPS.lure.range} m): it comes for you alone. Not bosses, Broodmothers or the centre lair. ${CAMPS.lure.cooldown} s cooldown.`,
}];

/** Refusal texts of the Lure (the server sends them as the `err` message). */
export const LURE_TEXT = {
  notAlien: 'Only Vey camp and nest creatures can be lured',
  boss: 'Bosses cannot be lured',
  core: 'A Broodmother cannot be lured',
  lair: 'The centre lair is a team job: its creatures cannot be lured',
  wild: 'Only camp and nest creatures can be lured',
  already: 'That creature is already lured',
  returning: 'That creature is heading home',
  busy: 'Deal with the creature you lured first',
  dormant: 'That creature is asleep',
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

/** Shifts base tierWeights upward by camp tier (1..3) and budget bandBoost (0..1). */
export function campTierWeights(baseWeights, tier = 1, bandBoost = 0) {
  const shift = Math.min(0.85, (CAMPS.tiers.tierShift[tier] ?? 0) + bandBoost * 0.25);
  if (!(shift > 0)) return baseWeights;
  const out = [...baseWeights];
  for (let i = out.length - 2; i >= 0; i--) {
    const move = out[i] * shift;
    out[i] -= move;
    out[i + 1] += move;
  }
  return out;
}

