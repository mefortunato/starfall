// Tunable numbers of combat (DESIGN §16.9, contract docs/contracts/combat.md). Logic is in
// combat.js; every number it uses is here.

export const COMBAT = {
  // A turret's hit chance = clamp(base + (AR - DEF) * k, minHit, maxHit); DEF is ~0 for a plain soldier who stands in the open.
  base: 0.55,
  k: 0.02,
  minHit: 0.05,
  maxHit: 0.95,
  // A soldier's attack never rolls to hit: they aimed it. x damage = clamp(1 + (attack rating - 1) * ar + (1 / spread - 1) * spread - DEF * def, min, max).
  rating: { ar: 0.5, spread: 0.15, def: 0.015, min: 0.5, max: 1.6 },
  critBase: 0.05,        // crit chance before gear and perks (stat `crit`, attack `critAdd`)
  critMul: 1.5,          // damage multiplier on a crit (times the stat `critMul`)
  selectRange: 130,      // m: furthest you can select a target (to its centre); a target is dropped past x selectSlack
  selectSlack: 1.15,
  visualRange: 170,      // m: `shot` events go to everyone this close to the attacker
  cloakReveal: 6,        // m: a cloaked soldier can be targeted this close
  // DEF additions against turrets
  moveDefFrom: 3.1,      // m/s: a victim moving faster than this is harder to hit
  moveDefPer: 0.9,       // DEF per m/s above moveDefFrom
  moveDefMax: 6,
  moveStale: 0.5,        // s: a person who has not reported a position for this long counts as standing still
  coverDef: 12,          // (B.3: was 4) DEF when the line to the victim's head or feet is blocked (partly behind something)
  coverHeights: [0.92, 0.1], // fractions of the victim's height tested for cover, besides the chest
  raceDef: { terran: 0, graven: -2.5, lumen: 0, kestrel: 2.5 }, // size: Graven are easy to hit, Kestrel hard
  aimHeight: 0.6,        // fraction of a body's height aimed at
  structAimHeight: 3,    // m above a structure's base (at most half its height)
  missRing: [0.9, 1.5],  // a projectile that misses lands this many splash radii from the target
  flightStep: 0.05,      // s: simulation step assumed when aiming a projectile's arc
  minFlight: 0.1,        // s: shortest projectile flight
  menderCredits: { heal: 1.2, repair: 0.8 }, // credits a Mender gives its user per heal / repair tick
  pvpDamage: 0.22,       // x damage one soldier deals to another (with B.3's intervals and health a duel with starting weapons lasts ~20-30 s; tools/duel.mjs)
  // A soldier or creature counts as moving above this (m/s, horizontal, the server's tracked speed).
  movingSpeed: 0.8,
  turretPlayerDamage: 0.5,// x damage a turret deals to soldiers
  turret: { ar: 10, dmgVar: 0.2 },  // turrets roll like weapons; damage = the turret's dmg x (1 +- dmgVar)
};

// Per weapon: interval (s between attacks, before the fireRate stat), dmg [min, max] (for projectile weapons the
// blast's damage), range (m, to the target's edge), threat (how dangerous bots think it is). B.3 slowed the combat clock: intervals x1.5
// (melee more). The mender heals (heal) a friendly soldier or repairs (repair) a friendly structure per interval.
/**
 * Changing the weapon in hand (arsenal.js selectWeapon): nothing can be done with the new one for `time` seconds. Gear (`swapSpeed`,
 * weapon-mods.js) and the Deadeye's ranks (extras-data.js `swap`) shorten it, through the soldier stat `swap`; gear takes at most `maxFaster` off.
 */
export const WEAPON_SWITCH = { time: 0.5, maxFaster: 0.6 };

export const WEAPON_COMBAT = {
  pistol: { interval: 0.429, dmg: [14, 20], range: 60, threat: 10 },
  carbine: { interval: 0.167, dmg: [9, 13], range: 75, threat: 10 },
  scatter: { interval: 1.25, dmg: [32, 50], range: 24, threat: 12 },
  rail: { interval: 2, dmg: [70, 90], range: 120, threat: 16 },
  launcher: { interval: 1.66, dmg: [75, 95], range: 100, threat: 10 },
  grenade: { interval: 1.5, dmg: [80, 100], range: 40, threat: 9 },
  mender: { interval: 0.6, heal: [8, 9.6], repair: [42, 48], range: 14 },
  // Melee (N.2a): about 3 m, high damage per interval, no ammo. Range is to the target's edge, like every weapon.
  // blade, arcblade, breaker: the units' weapons. Their swings (time, reach, damage to soldiers) are in units-data.js; `dmg`
  // here is what a quick swing does to creatures and structures.
  blade: { interval: 0.8, dmg: [13, 18], range: 3, threat: 12 },
  arcblade: { interval: 1.65, dmg: [35, 46], range: 3.1, threat: 14 },
  breaker: { interval: 2.4, dmg: [68, 88], range: 3.5, threat: 12 },
  // The Breach Ram: against structures dmg x WEAPONS.ram.structMul (about 160 per second, twice the Siege Launcher's
  // sustained rate); against soldiers a weak, slow weapon (about 25 per second).
  ram: { interval: 2.4, dmg: [52, 68], range: 3.4, threat: 9 },
};

// Who fights whom (combat.js): an attack counts as fighting its target for `window` s; "in combat" also means hurt within
// `hurtWindow` s. The nearest hostile: the first kind in `priority` with a candidate in range and sight (player: an enemy soldier,
// entity: anything else with a hitbox, e.g. a decoy); at most `maxChecks` sight tests per kind; `prefilterSlack`: m added to the
// weapon range when far candidates are dropped before the exact test.
export const FIGHT = {
  window: 4,
  hurtWindow: 5,
  priority: ['player', 'alien', 'structure', 'entity'],
  maxChecks: 10,
  prefilterSlack: 20,
};
