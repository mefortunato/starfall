// Training (DESIGN §17.22): a short scripted match that teaches one new player both seats. Logic: systems/training.js (the
// steps) and bot-training.js (the sparring partner). Words and keys: client/src/training-ui-data.js. Times in seconds,
// distances in metres.

export const TRAINING = {
  // opening: false = the base starts empty, so the Armory is the first thing standing in it
  settings: { outposts: false, lanes: false, fields: false, opening: false },
  soldiers: 1,
  seed: 7,                  // always the same map, so the lesson is always the same
  pause: 1.4,               // a finished step stays on screen this long before the next one
  // The course: flat ground near your own base, start -> first marker -> second marker (the sparring ground).
  course: {
    from: [34, 80], step: 6, angles: 24,       // where the start may be, from the stronghold's centre
    turns: [-0.7, 0, 0.7],                     // the walk's direction against the line to the map's centre (rad)
    walk: 18, bend: 0.6, sprint: 34, post: 7,  // m to the first marker, turn (rad), m to the second, m on to the partner's post
    clear: 9, slope: 1.6,                      // room needed at the end, and the height difference that is good enough
  },
  reach: 3,                 // m from a marker that counts as there
  far: 45,                  // the partner walks back to its post when you are further away than this
  // What keeps a beginner in the lesson: blows to you are softened and never the last one; the partner lasts until its step.
  you: { dmg: 0.35, floor: 0.3, heal: 6 },
  partner: { floor: 0.4, heal: 30, name: 'Sparring partner', guardName: 'Stronghold guard' },
  bot: {
    respawn: 1.5,
    turn: 4,                // rad/s
    stand: 2.6,             // walks up to this distance
    every: 2.4,             // attack mode: s from one swing to the next
    guardFor: [2.6, 0.7],   // guard mode: s with the guard up, s down
    spar: { level: 1, hp: 0.6 },   // the real fight: the Duel Yard's first level with this share of its health
  },
  need: { strike: 3, guard: 2 },
  sameBlow: 0.25,           // hits closer together than this are one strike
  crate: { base: ['armor.weave.chest', 'armor.scrapmail.chest'], tier: 1 },   // what lies in the crate, per team
  base: { flux: 600, buildTime: 9 },           // the commander's part: at least this much flux, and quick building
  siege: { hp: 900, relay: 46, spread: 8 },    // the enemy stronghold's health, and how far from it your relay stands
};

/**
 * The lesson in order. seat: which screen the player is on. bot: what the partner does meanwhile (null = away).
 * need: how many times (TRAINING.need), else once.
 */
export const TRAINING_STEPS = [
  { id: 'move', seat: 'soldier', bot: null },
  { id: 'sprint', seat: 'soldier', bot: null },
  { id: 'strike', seat: 'soldier', bot: 'stand' },
  { id: 'guard', seat: 'soldier', bot: 'attack' },
  { id: 'break', seat: 'soldier', bot: 'guard' },
  { id: 'duel', seat: 'soldier', bot: 'spar' },
  { id: 'loot', seat: 'soldier', bot: null },
  { id: 'chair', seat: 'dead', bot: null },
  { id: 'hire', seat: 'commander', bot: null },
  { id: 'build', seat: 'commander', bot: null },
  { id: 'order', seat: 'commander', bot: null },
  { id: 'leave', seat: 'commander', bot: null },
  { id: 'deploy', seat: 'dead', bot: null },
  { id: 'siege', seat: 'soldier', bot: 'spar' },
];
export const stepIndex = (id) => TRAINING_STEPS.findIndex((s) => s.id === id);
