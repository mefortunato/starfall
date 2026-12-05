// Tunable numbers of the abilities system (shared/game/systems/abilities.js) that are not item
// parameters. Each program's and utility's own numbers (cooldown, duration, range, hp, charges,
// damage...) live on its base in items-data.js and are read with abilityParams(item).

export const ABILITIES = {
  // Aim vectors sent with program / utility must have a length within 1 ± this.
  aimTolerance: 0.2,
  // Most a programCooldown item effect may cut from a program's cooldown (0.5 = half).
  maxCooldownReduction: 0.5,

  blink: {
    eye: 1.2,         // the blink ray starts this far above the feet
    margin: 0.9,      // stop this far short of a wall or the ground
    step: 0.5,        // back off by this much while the landing spot is inside a solid
    minDistance: 1,   // shorter than this fails ("No room to blink") and costs no cooldown
    edge: 30,         // keep this far inside the map edge (as movement validation does)
    body: 0.6,        // height above the feet of the no-walls-in-between check
    groundAim: -0.2,  // aim y below this lands where the aim meets the terrain
  },
  wall: {
    distance: 3,      // centre of the wall in front of the soldier (m)
    height: 2.6,      // above the ground at its centre
    thickness: 0.6,
    sink: 0.6,        // how far it reaches below the ground (for slopes)
  },
  scan: {},
  jack: {},
  overdrive: {},
  beacon: {},
  stim: {},
  mine: {
    distance: 1.2,    // placed this far in front of the feet
    armTime: 1,       // seconds before it can trigger
    life: 120,        // seconds before an untriggered mine fizzles
    maxPerPlayer: 4,  // more than this and the owner's oldest mine fizzles
    triggerHeight: 2.5, // a soldier triggers it within `trigger` m horizontally and this vertically
    structMul: 1,     // damage multiplier against structures and walls
  },
  decoy: {
    distance: 2,      // placed this far in front of the soldier
    hp: 80,
    defense: 0,       // DEF against attack rolls
    priority: 0.25,   // turrets rank it as if it were this fraction of its distance away
  },
  flare: {
    range: 80,        // thrown along the aim up to this far (stops at terrain or a wall)
    priority: 0.1,    // own turrets rank targets near it as if this fraction of their distance away
  },
  repair: {
    range: 8,         // the friendly structure must be within this far along the aim
  },
};
