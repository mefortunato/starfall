// Tunable numbers of tab-target combat (DESIGN §16, contract docs/contracts/combat.md). Logic is in
// combat.js; every number it uses is here.

export const COMBAT = {
  // Hit chance = clamp(base + (AR - DEF) * k, minHit, maxHit). AR is ~10 for a basic weapon, DEF ~0 for a plain soldier.
  base: 0.55,
  k: 0.02,
  minHit: 0.05,
  maxHit: 0.95,
  critBase: 0.05,        // crit chance before gear and perks (stat `crit`, attack `critAdd`)
  critMul: 1.5,          // damage multiplier on a crit (times the stat `critMul`)
  selectRange: 130,      // m: furthest you can select a target (to its centre); a target is dropped past x selectSlack
  selectSlack: 1.15,
  visualRange: 170,      // m: `shot` events go to everyone this close to the attacker
  cloakReveal: 6,        // m: a cloaked soldier can be targeted this close
  // DEF additions
  moveDefFrom: 3.1,      // m/s: a victim moving faster than this is harder to hit
  moveDefPer: 0.9,       // DEF per m/s above moveDefFrom
  moveDefMax: 6,
  moveStale: 0.5,        // s: a person who has not reported a position for this long counts as standing still
  coverDef: 12,          // (B.3: was 4) DEF when the line to the victim's head or feet is blocked (partly behind something)
  // Outnumbered (B.3, DESIGN §16.7): a soldier that several enemy soldiers are auto-attacking is harder to hit, `def` DEF
  // per attacker beyond the first (at most `max` of them). Two on one still wins most fights, but skill (cover, line of
  // sight, heals, timing) can turn it; without it numbers always won small skirmishes.
  outnumbered: { def: 10, max: 2 },
  coverHeights: [0.92, 0.1], // fractions of the victim's height tested for cover, besides the chest
  raceDef: { terran: 0, graven: -2.5, lumen: 0, kestrel: 2.5 }, // size: Graven are easy to hit, Kestrel hard
  raceAr: { terran: 1.25 },  // race bonus on AR (Terran's old "25% less spread")
  aimHeight: 0.6,        // fraction of a body's height aimed at
  structAimHeight: 3,    // m above a structure's base (at most half its height)
  missRing: [0.9, 1.5],  // a projectile that misses lands this many splash radii from the target
  flightStep: 0.05,      // s: simulation step assumed when aiming a projectile's arc
  minFlight: 0.1,        // s: shortest projectile flight
  menderCredits: { heal: 1.2, repair: 0.8 }, // credits a Mender gives its user per heal / repair tick
  pvpDamage: 0.22,       // x damage one soldier deals to another (with B.3's intervals and health a duel with starting weapons lasts ~20-30 s; tools/duel.mjs)
  // Ranged settle (DESIGN §17.2): a ranged weapon cannot attack while its user moves. A soldier, spitter or other ranged
  // attacker counts as moving above `movingSpeed` (m/s, horizontal, the server's tracked speed); the next attack waits
  // until it has stood still for `rangedSettle` seconds (a weapon's own `settle` in WEAPON_COMBAT overrides this; 0 = exempt).
  // Melee weapons, the Nano Mender, grenades, turrets and the hovering Wisp Drone are exempt.
  movingSpeed: 0.8,
  rangedSettle: 0.9,
  turretPlayerDamage: 0.5,// x damage a turret deals to soldiers
  turret: { ar: 10, dmgVar: 0.2 },  // turrets roll like weapons; damage = the turret's dmg x (1 +- dmgVar)
};

// Per weapon: interval (s between attacks, before the fireRate stat), dmg [min, max] (for projectile weapons the
// blast's damage), range (m, to the target's edge), ar (base attack rating). B.3 slowed the combat clock: intervals x1.5
// (melee more) and settle times x1.5 against the N.2a values. The mender heals (heal) a friendly
// soldier or repairs (repair) a friendly structure per interval. settle: seconds a ranged weapon needs after its user
// stopped moving (default COMBAT.rangedSettle; 0 = fires on the move); melee weapons (WEAPONS[id].melee) never settle.
export const WEAPON_COMBAT = {
  pistol: { interval: 0.429, dmg: [14, 20], range: 60, ar: 10, settle: 0.5 },
  carbine: { interval: 0.167, dmg: [9, 13], range: 75, ar: 10 },
  scatter: { interval: 1.25, dmg: [32, 50], range: 24, ar: 12, settle: 0.6 },
  rail: { interval: 2, dmg: [70, 90], range: 120, ar: 16, settle: 1.5 },
  launcher: { interval: 1.66, dmg: [75, 95], range: 100, ar: 10, settle: 1.5 },
  grenade: { interval: 1.5, dmg: [80, 100], range: 40, ar: 9, settle: 0 },
  mender: { interval: 0.6, heal: [8, 9.6], repair: [42, 48], range: 14, settle: 0 },
  // Melee (N.2a): about 3 m, high damage per interval, no ammo. Range is to the target's edge, like every weapon.
  // blade, arcblade, breaker: the units' weapons. Their swings (time, reach, damage to soldiers) are in units-data.js; `dmg`
  // here is what a quick swing does to creatures and structures.
  blade: { interval: 0.8, dmg: [13, 18], range: 3, ar: 12 },
  arcblade: { interval: 1.65, dmg: [35, 46], range: 3.1, ar: 14 },
  breaker: { interval: 2.4, dmg: [68, 88], range: 3.5, ar: 12 },
  // The Breach Ram: against structures dmg x WEAPONS.ram.structMul (about 160 per second, twice the Siege Launcher's
  // sustained rate); against soldiers a weak, slow weapon (about 25 per second).
  ram: { interval: 2.4, dmg: [52, 68], range: 3.4, ar: 9 },
};
