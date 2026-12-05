// Numbers for the weapon-mods system that items-data.js EFFECTS does not already hold. Effect
// values themselves (burst rounds, slug damage, overcharge charge time and overheat, cluster
// bomblet count and damage share, chain range) are read from EFFECTS params in items-data.js.

export const WEAPON_MODS = {
  // Burst Converter: extra wait after each burst (seconds), and the idle gap that starts a fresh burst.
  burst: { pause: 0.22, reset: 0.5 },
  // Slug Barrel: the slug's damage is (its effect value / the weapon's average damage) x dmgMul, with arMul on AR.
  slug: { dmgMul: 1, arMul: 1.3 },
  // Pellets per attack of the weapons a pelletDelta mod fits (damage scales with the pellet count).
  pellets: { scatter: 9 },
  // Steady Optic (+ AR while still): a soldier moving slower than this (m/s) counts as "still" (there is no crouch).
  stillSpeed: 1.2,
  // Cluster Warhead: blast radius of one bomblet (m); its damage is the rocket's times the effect's share.
  bomblet: { splash: 2.6 },
  // Blast Guard and Sapper Coat: self-damage from your own explosives can fall by at most this much.
  maxSelfReduction: 0.9,
  // Weapons whose explosions count as "your own explosives" for selfExplosiveDmg.
  explosiveWeapons: ['grenade', 'launcher'],
  // How gear changes the weapon specials of the action system (actions.js, systems/weapon-mods.js specialPlan):
  specials: {
    burstExtraRolls: 1,        // Burst Converter: Burst Volley rolls one more time
    overchargeCrit: 0.5,       // Overcharge: Aimed Shot crit chance += effect value x this (0.6 -> +0.3)
    headshotCrit: 0.5,         // headshot trait: every weapon special's crit chance += effect value x this
    pierce: { range: 14, lateral: 1.6, dmgMul: 0.7 }, // Piercing Coil: one more enemy within `range` m behind the target
                               // and `lateral` m of the line, hit with the same rolls at x dmgMul damage
    clusterMul: { 'launcher.demolition': 2 }, // Cluster Warhead: bomblet count multiplier for these actions
  },
};
