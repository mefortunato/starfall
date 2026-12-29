// Units (DESIGN §17.19 C): every race fields three, chosen at each deploy. A unit is a body and the melee weapon it always
// carries; nothing else sells melee weapons. `UNIT_TIERS` holds the numbers (the same for every race, so a duel is read by
// the unit, not the race), `UNITS` the names. Swing rules: systems/guard.js. Times in seconds, distances in metres.

/**
 * weapon    the WEAPONS id it carries          hp      health on top of the race's own
 * cost      credits per deploy                 speed   x movement speed
 * req       structures the team needs          look    BLADE_SETS name (client/src/blade-moves-data.js)
 * swings    dmg = health a landed swing takes from a soldier (before gear); it lands `windup` after the press on whoever is
 *           within `reach` and `arc` (half-angle, rad) of where the attacker then faces. interval: press to the next press.
 *           recover: after the blow, before a guard can go up. breaks: beats a guard. fragile: a hit taken in the windup
 *           stops it. targets: how many it can hit. through: least share of the damage that passes a guard
 * guard     arc: half-angle covered. raise: from the press until it covers. fresh: a guard younger than this staggers the
 *           attacker. share: of a guarded swing's damage that comes through. again: after lowering, before the next raise.
 *           riposte: { for, mul } after a fresh guard, the next swing begun within `for` s does x `mul`
 *           stagger: how long an attacker stands open after hitting this unit's fresh guard. It sets how many quick swings the
 *           blocker lands in that time (owner's rule): the first unit two, the second one, the top none
 */
export const UNIT_TIERS = [
  {
    tier: 1, style: 'Quick', weapon: 'blade', look: 'light', hp: 0, speed: 1, cost: 0, req: [],
    swings: {
      light: { dmg: 19, windup: 0.4, interval: 0.8, recover: 0.1, reach: 3.4, arc: 0.7 },
      lunge: { dmg: 24, windup: 0.45, interval: 1, recover: 0.2, reach: 3.4, arc: 0.7 },   // starts when the Lunge lands
      heavy: { dmg: 18, windup: 0.75, interval: 1.8, recover: 0.35, reach: 3.4, arc: 0.7, breaks: true, fragile: true },
    },
    guard: { arc: Math.PI / 3, raise: 0.05, fresh: 1.1, share: 0.2, again: 0.3, stagger: 1.55 },
    cooldowns: { 'melee.dash': 6, 'melee.stagger': 5 },
  },
  {
    tier: 2, style: 'Steady', weapon: 'arcblade', look: 'steady', hp: 60, speed: 0.97, cost: 150, req: ['armory', 'hold2'],
    swings: {
      light: { dmg: 38, windup: 0.6, interval: 1.65, recover: 0.25, reach: 3.5, arc: 0.75 },
      lunge: { dmg: 38, windup: 0.6, interval: 1.8, recover: 0.35, reach: 3.5, arc: 0.7 },
      heavy: { dmg: 26, windup: 0.9, interval: 2.2, recover: 0.45, reach: 3.5, arc: 0.7, breaks: true, fragile: true },
    },
    guard: { arc: 1.25, raise: 0.08, fresh: 1.5, share: 0.08, again: 0.5, stagger: 1.1, riposte: { for: 1.6, mul: 1.3 } },
    cooldowns: { 'melee.dash': 8, 'melee.stagger': 6 },
  },
  {
    tier: 3, style: 'Crushing', weapon: 'breaker', look: 'heavy', hp: 130, speed: 0.9, cost: 350, req: ['armory', 'hold3'],
    swings: {
      light: { dmg: 56, windup: 0.85, interval: 2.4, recover: 0.45, reach: 3.9, arc: 1.15, targets: 3, through: 0.35 },
      lunge: { dmg: 56, windup: 0.85, interval: 2.6, recover: 0.5, reach: 3.8, arc: 0.8, through: 0.35 },
      heavy: { dmg: 44, windup: 1.15, interval: 3, recover: 0.6, reach: 3.8, arc: 0.8, targets: 2, breaks: true, fragile: true },
    },
    guard: { arc: 0.9, raise: 0.18, fresh: 0.8, share: 0.3, again: 0.8, stagger: 0.6 },
    cooldowns: { 'melee.dash': 11, 'melee.stagger': 8 },
  },
];

/** Per race, first to top: the unit's name, its weapon's name and one line about it. */
export const UNITS = {
  terran: [
    { name: 'Picket', weapon: 'Service Blade', text: 'Colony guard with a plain blade.' },
    { name: 'Shieldhand', weapon: 'Arc Blade', text: 'Veteran who waits for your mistake.' },
    { name: 'Groundbreaker', weapon: 'Breaker Maul', text: 'Powered frame and a two-handed maul.' },
  ],
  graven: [
    { name: 'Hewer', weapon: 'Ore Cutter', text: 'Miner with a face-cutting blade.' },
    { name: 'Bulwarker', weapon: 'Slag Edge', text: 'Tunnel warden behind a burning edge.' },
    { name: 'Deepcrusher', weapon: 'Shaft Hammer', text: 'Carries the hammer that opens mountains.' },
  ],
  lumen: [
    { name: 'Glint', weapon: 'Sliver', text: 'Novice with a needle-thin blade.' },
    { name: 'Lattice Guard', weapon: 'Phase Edge', text: 'Reads the blow before it is thrown.' },
    { name: 'Null Bearer', weapon: 'Mass Rod', text: 'Swings a rod that weighs what it wants to.' },
  ],
  kestrel: [
    { name: 'Darter', weapon: 'Quill', text: 'Scout who strikes and is gone.' },
    { name: 'Talonguard', weapon: 'Storm Talon', text: 'Turns your swing into theirs.' },
    { name: 'Skyfaller', weapon: 'Thunderhead', text: 'Comes down with all their weight behind the head.' },
  ],
};

export const TOP_TIER = UNIT_TIERS.length;
export const UNIT_WEAPONS = UNIT_TIERS.map((u) => u.weapon);

/** A whole tier 1..3 from anything. */
export const cleanTier = (n) => { const t = Math.round(Number(n)); return t >= 1 && t <= TOP_TIER ? t : 1; };
/** The numbers of a tier. */
export const unitTier = (n) => UNIT_TIERS[cleanTier(n) - 1];
/** The tier that carries melee weapon `id`, or 0. */
export const tierOfWeapon = (id) => UNIT_WEAPONS.indexOf(id) + 1;
/** The tier a soldier's items show (their melee weapon gives it away), or 0. */
export const tierOfItems = (items) => (items || []).reduce((t, id) => t || tierOfWeapon(id), 0);
/** { name, weapon, text } of a race's unit. */
export const unitInfo = (race, tier) => (UNITS[race] || UNITS.terran)[cleanTier(tier) - 1];
/** `tech` holds NO_ELITE when the team gave its top unit up for a Last Stand (systems/laststand.js). */
export const NO_ELITE = 'gave:elite';
export const unitUnlocked = (tier, tech) => unitTier(tier).req.every((r) => tech.has(r)) && !(cleanTier(tier) === TOP_TIER && tech.has(NO_ELITE));

/** Perks and gear together add at most this much health (share of the race's) and damage to soldiers: less than one unit step. */
export const UNIT_CAP = { health: 0.25, damage: 0.25, sources: ['inventory', 'perks', 'pperks'] };

/** A kill pays the killer this share of what the victim's unit costs, on top of MATCH.killCredits. */
export const BOUNTY = { share: 0.25 };
