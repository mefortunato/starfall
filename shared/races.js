// Playable races of K-7. Used by both sides: the client builds models and applies movement
// modifiers, the server validates the race on join and scales its speed check to match.
//
// The four archetypes follow the classic split of a sci-fi MMO roster: a balanced baseline
// human, a gene-forged strength caste, a psionic intellect caste and a lithe agility caste.
// Every race has the same total of attribute points; they are just spent differently.

export const STATS = [
  { id: 'str', label: 'Strength' },
  { id: 'agi', label: 'Agility' },
  { id: 'sta', label: 'Stamina' },
  { id: 'int', label: 'Intellect' },
  { id: 'psy', label: 'Psyche' },
];
export const STAT_MAX = 10;

export const RACES = {
  terran: {
    id: 'terran',
    name: 'Terran',
    focus: 'Balanced',
    blurb: 'Unmodified colonists from the first landing wave. Adaptable, stubborn and good at everything without being great at anything.',
    stats: { str: 5, agi: 5, sta: 5, int: 5, psy: 5 },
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
    stats: { str: 9, agi: 3, sta: 8, int: 2, psy: 3 },
    speed: 0.92,
    jump: 0.88,
    gravity: 1.1,
    hp: 225, regen: 0,
    height: 2.7, radius: 0.7,
    perk: 'Bulwark: 225 health.',
  },
  lumen: {
    id: 'lumen',
    name: 'Lumen',
    focus: 'Intelligence',
    blurb: 'Bred for nano-lattice research. Gaunt bodies carry enlarged, implant-wired minds; their temple nodes can soften a fall the way no muscle could.',
    stats: { str: 2, agi: 4, sta: 3, int: 9, psy: 7 },
    speed: 0.97,
    jump: 1.0,
    gravity: 0.7,   // nano-implants soften their falls
    hp: 145, regen: 6,
    height: 2.1, radius: 0.45,
    perk: 'Nano-wired: regenerates 6 health/s; the Nano Mender works 50% faster.',
  },
  kestrel: {
    id: 'kestrel',
    name: 'Kestrel',
    focus: 'Agility',
    blurb: 'Wiry scouts gene-tailored for low gravity. Reverse-jointed legs, fast-twitch muscle and featherweight gear make them the quickest thing on two feet.',
    stats: { str: 4, agi: 9, sta: 5, int: 4, psy: 3 },
    speed: 1.12,
    jump: 1.25,
    gravity: 1.0,
    hp: 135, regen: 0,
    height: 1.95, radius: 0.42,
    perk: 'Fleet: fastest runner and highest jumper.',
  },
};

export const RACE_IDS = Object.keys(RACES);
export const DEFAULT_RACE = 'terran';

export function getRace(id) {
  return RACES[id] || RACES[DEFAULT_RACE];
}
