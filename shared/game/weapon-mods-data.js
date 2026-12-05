// Numbers for the weapon-mods system that items-data.js EFFECTS does not already hold. Effect
// values themselves (burst rounds, slug damage, overcharge charge time and overheat, cluster
// bomblet count and damage share, chain range) are read from EFFECTS params in items-data.js.

export const WEAPON_MODS = {
  // Burst Converter: extra wait after each burst (seconds), and the idle gap that starts a fresh burst.
  burst: { pause: 0.22, reset: 0.5 },
  // Slug Barrel: the slug's spread relative to the weapon's (accurate out to its range).
  slug: { spreadMul: 0.12 },
  // Steady Optic: a soldier moving slower than this (m/s) counts as "still" (there is no crouch).
  stillSpeed: 1.2,
  // Cluster Warhead: blast radius of one bomblet (m); its damage is the rocket's times the effect's share.
  bomblet: { splash: 2.6 },
  // Blast Guard and Sapper Coat: self-damage from your own explosives can fall by at most this much.
  maxSelfReduction: 0.9,
  // Weapons whose explosions count as "your own explosives" for selfExplosiveDmg.
  explosiveWeapons: ['grenade', 'launcher'],
};
