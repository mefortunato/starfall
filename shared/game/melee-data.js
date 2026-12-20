// Melee and ranged mix (docs/DESIGN.md §17.2, work package N.2a). The numbers of the melee actions and the helpers that
// say what counts as melee or ranged. The weapons themselves are in data.js WEAPONS (`melee: true`) and combat-data.js
// WEAPON_COMBAT (range, interval, damage); the ranged settle rule is COMBAT.rangedSettle / movingSpeed there.
// Logic: systems/melee.js (the two actions, stun, counters), combat.js (settle), actions.js (the same gates for specials).
// Every number is here; names and numbers are original.

import { WEAPONS } from './data.js';
import { COMBAT, WEAPON_COMBAT } from './combat-data.js';

/** Is weapon id a melee weapon? */
export const isMelee = (id) => !!WEAPONS[id]?.melee;

/** Does weapon id attack from a distance (so it has to settle)? Not melee, not the mender, not a thrown grenade with settle 0. */
export const isRanged = (id) => !!WEAPON_COMBAT[id] && !isMelee(id) && settleOf(id) > 0;

/** Seconds a user must stand still before weapon id can attack (0 = never has to). Gear and professions scale it through the `rangedSettle` hook. */
export function settleOf(id) {
  if (!WEAPON_COMBAT[id] || isMelee(id)) return 0;
  return WEAPON_COMBAT[id].settle ?? COMBAT.rangedSettle;
}

export const MELEE = {
  // Lunge (a gap closer): jump to the target's side and strike at once. Works from `minRange` to `maxRange` metres (to the target's
  // edge); lands `stopShort` m from its edge. The strike uses these multipliers on the weapon's damage and AR.
  dash: { minRange: 3.5, maxRange: 18, stopShort: 1.4, step: 0.75, margin: 0.4, dmgMul: 1.2, arMul: 1.25, cooldown: 8 },
  // Stagger (a stun): a heavy blow; on a hit the target is stunned (cannot move or attack) for `stun[weapon]` seconds
  // (soldiers) or x `entityMul` (aliens). A stunned target is immune to a new stun for `immune` s afterwards (no chain stuns).
  stagger: { dmgMul: 0.9, arMul: 1.15, cooldown: 14, stun: { blade: 1.0, arcblade: 1.2, breaker: 2.2, ram: 1.4 }, entityMul: 1.4, immune: 4, speed: 0.05 },
  // Breaching Blow (the Breach Ram's special, DESIGN §8.7): one charged strike at an enemy structure for `dmgMul` x the
  // ram's damage (its structMul applies as well). Structures only.
  breach: { dmgMul: 2.5, cooldown: 12 },
};

/** Action records for the C.2 registry (match.actions.register) and the client action bar. Both need a melee weapon in hand. */
const mel = (o) => ({ kind: 'weapon', group: 'melee', requires: { melee: true }, gcd: true, cast: 0, castBreak: null, cost: {}, los: true, ...o });
export const ACTION_LIST = [
  mel({ id: 'melee.dash', name: 'Lunge', icon: 'lunge', target: 'enemy', kinds: ['player', 'entity'], range: MELEE.dash.maxRange,
    cooldown: MELEE.dash.cooldown, desc: 'Close the gap: dash to an enemy up to 18 m away and strike it at once with a heavy blow. Melee weapons only.' }),
  mel({ id: 'melee.stagger', name: 'Stagger', icon: 'stagger', target: 'enemy', kinds: ['player', 'entity'], range: null,
    cooldown: MELEE.stagger.cooldown, desc: 'A crushing blow that stuns the target: it cannot move or attack for a moment (Arc Blade 1.2 s, Breaker 2.2 s). Melee weapons only.' }),
  mel({ id: 'melee.breach', name: 'Breaching Blow', icon: 'breach', target: 'enemy', kinds: ['structure'], range: null, requires: { melee: true, weapon: 'ram' },
    cooldown: MELEE.breach.cooldown, desc: 'Drive the ram home: one charged strike at an enemy structure for 2.5x damage. Breach Ram only.' }),
];
