// Playable races of K-7. Used by both sides: the client builds models and applies movement
// modifiers, the server validates the race on join and scales its speed check to match.
//
// The four archetypes: a balanced baseline human, a gene-forged heavy caste, a psionic caste and
// a lithe, fast caste. What sets them apart in play is in these numbers (speed, jump, gravity,
// health, regeneration, size) and the perk line; the race x profession pairings are in
// shared/game/synergies-data.js.
//
// Health and the regeneration delay decide even fights (X.7, DESIGN §17.8): tune them with tools/pair-balance.mjs. The delay must stay
// longer than the gap between two blows of a sword fight, or Lumen heal in the middle of a duel.

export const RACES = {
  terran: {
    id: 'terran',
    name: 'Terran',
    focus: 'Balanced',
    blurb: 'Unmodified colonists from the first landing wave. Adaptable, stubborn and good at everything without being great at anything.',
    speed: 1.0,     // multiplier on walk/sprint speed
    jump: 1.0,      // multiplier on jump velocity
    gravity: 1.0,   // multiplier on gravity while airborne
    hp: 160, regen: 0, // health; health regenerated per second
    height: 1.95, radius: 0.45, // hitbox (an upright cylinder)
    perk: 'Steady: weapons kick and spread 25% less.',
  },
  graven: {
    id: 'graven',
    name: 'Graven',
    focus: 'Strength',
    blurb: 'A labour caste gene-forged for heavy-world mining. Dense bone, thick hide and enough raw power, with an exo-frame on top, to tear a hauler door off its rails.',
    speed: 0.92,
    jump: 0.88,
    gravity: 1.1,
    hp: 180, regen: 0,
    height: 2.7, radius: 0.7,
    perk: 'Bulwark: 180 health, the most of any race.',
  },
  lumen: {
    id: 'lumen',
    name: 'Lumen',
    focus: 'Intelligence',
    blurb: 'Bred for nano-lattice research. Gaunt bodies carry enlarged, implant-wired minds; their temple nodes can soften a fall the way no muscle could.',
    speed: 0.97,
    jump: 1.0,
    gravity: 0.7,   // nano-implants soften their falls
    hp: 145, regen: 6, regenDelay: 4, // seconds without being hurt before it starts
    height: 2.1, radius: 0.45,
    perk: 'Nano-wired: regenerates 6 health/s after 4 s without being hurt; the Nano Mender works 50% faster.',
  },
  kestrel: {
    id: 'kestrel',
    name: 'Kestrel',
    focus: 'Agility',
    blurb: 'Wiry scouts gene-tailored for low gravity. Long springy legs, fast-twitch muscle and featherweight gear make them the quickest thing on two feet.',
    speed: 1.12,
    jump: 1.25,
    gravity: 1.0,
    hp: 152, regen: 0,
    height: 1.95, radius: 0.42,
    perk: 'Fleet: fastest runner and highest jumper.',
  },
};

export const RACE_IDS = Object.keys(RACES);
export const DEFAULT_RACE = 'terran';

export function getRace(id) {
  return RACES[id] || RACES[DEFAULT_RACE];
}
