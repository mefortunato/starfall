// Tunables of the character action animations (M.3d): melee swing, ranged recoil, hit flinch and the directional death.
// Numbers only: the curves and the layer are in action-anim.js, they are applied by character.js. Angles are radians, as in
// locomotion.js (a negative shoulder swings the arm forward and up, a positive elbow bends it, a positive lean is forward).

/**
 * Melee swings. `dur` is the time of the whole swing (wind-up, strike, recover) as a share of the weapon's attack interval
 * (WEAPON_COMBAT[w].interval, shared/game/combat-data.js), kept between `min` and `max` seconds, so a slow heavy weapon swings
 * slowly and a fast blade quickly. `style` picks the keyframes: slash (blade, arcblade), heavy (breaker), lunge (melee.dash) and
 * stagger (melee.stagger). A `style` entry also has `durMul`: the Lunge is one quick thrust, the Stagger a slow crushing blow.
 *
 * Keyframes (`t` is the share of the swing): `w` how much the action replaces the walking/carry pose (0 = not at all),
 * `arm` = [shoulder, elbow] of the weapon arm (absolute), `ease` of the way to the key ('in' accelerates into a strike, 'out'
 * brakes, 'smooth' both). The others are added to the walk pose: `lean` torso (forward +), `yaw` chest turn (right-back +),
 * `wp` weapon pitch about the hand (tip down +), `off` the free arm's
 * shoulder (it helps with a heavy blow).
 */
export const SWING = {
  dur: { min: 0.3, max: 1.0, frac: 0.25 },
  // The way each weapon swings: which style it uses by default, and its duration scale on top of `dur`.
  weapons: { blade: { style: 'slash', mul: 1 }, arcblade: { style: 'slash', mul: 0.9 }, breaker: { style: 'heavy', mul: 1 }, ram: { style: 'heavy', mul: 0.85 } },
  fallback: 'slash',
  durMul: { slash: 1, heavy: 1, lunge: 0.7, stagger: 1.2 },
  // The chest turns the other way on every second swing (a backhand), as a share of `yaw`.
  backhand: -0.6,
  // Seconds after a melee `act` / `dash` message during which the next swing of that body uses the special's style.
  specialWindow: 0.7,
  specials: { 'melee.dash': 'lunge', 'melee.stagger': 'stagger' },
  keys: {
    slash: [
      { t: 0,    w: 0, arm: [-0.8, 1.3], lean: 0,     yaw: 0,     wp: 0,    off: 0 },
      { t: 0.34, w: 1, arm: [-2.5, 1.5], lean: -0.14, yaw: 0.5,   wp: -0.7, off: -0.2, ease: 'out' },
      { t: 0.42, w: 1, arm: [-2.55, 1.5], lean: -0.16, yaw: 0.55, wp: -0.75, off: -0.25, ease: 'smooth' },
      { t: 0.58, w: 1, arm: [-0.45, 0.35], lean: 0.3, yaw: -0.55, wp: 0.9, off: 0.25, ease: 'in' },
      { t: 0.68, w: 1, arm: [-0.25, 0.3], lean: 0.34, yaw: -0.62, wp: 1.0, off: 0.3, ease: 'out' },
      { t: 1,    w: 0, arm: [-0.8, 1.3], lean: 0,     yaw: 0,     wp: 0,    off: 0, ease: 'smooth' },
    ],
    heavy: [
      { t: 0,    w: 0, arm: [-0.8, 1.3], lean: 0,     yaw: 0,     wp: 0,    off: 0 },
      { t: 0.5,  w: 1, arm: [-2.8, 1.2], lean: -0.26, yaw: 0.65,  wp: -0.9, off: -0.5, ease: 'smooth' },
      { t: 0.58, w: 1, arm: [-2.85, 1.2], lean: -0.28, yaw: 0.7,  wp: -0.95, off: -0.55, ease: 'smooth' },
      { t: 0.7,  w: 1, arm: [-0.3, 0.2], lean: 0.55,  yaw: -0.7,  wp: 1.1, off: 0.4, ease: 'in' },
      { t: 0.8,  w: 1, arm: [-0.25, 0.2], lean: 0.58, yaw: -0.72, wp: 1.15,  off: 0.45, ease: 'out' },
      { t: 1,    w: 0, arm: [-0.8, 1.3], lean: 0,     yaw: 0,     wp: 0,    off: 0, ease: 'smooth' },
    ],
    lunge: [
      { t: 0,    w: 0, arm: [-0.8, 1.3], lean: 0,     yaw: 0,     wp: 0,    off: 0 },
      { t: 0.22, w: 1, arm: [-1.3, 1.7], lean: -0.1,  yaw: 0.35,  wp: -0.2, off: -0.2, ease: 'out' },
      { t: 0.42, w: 1, arm: [-1.55, 0.05], lean: 0.5, yaw: -0.25, wp: 0.5, off: 0.3, ease: 'in' },
      { t: 0.62, w: 1, arm: [-1.5, 0.1],  lean: 0.46, yaw: -0.25, wp: 0.45, off: 0.3, ease: 'out' },
      { t: 1,    w: 0, arm: [-0.8, 1.3], lean: 0,     yaw: 0,     wp: 0,    off: 0, ease: 'smooth' },
    ],
    stagger: [
      { t: 0,    w: 0, arm: [-0.8, 1.3], lean: 0,     yaw: 0,     wp: 0,    off: 0 },
      { t: 0.42, w: 1, arm: [-2.35, 1.4], lean: -0.2, yaw: 0.6,   wp: -0.8, off: -0.4, ease: 'smooth' },
      { t: 0.58, w: 1, arm: [-0.9, 0.3],  lean: 0.5,  yaw: -0.65, wp: 0.8, off: 0.5, ease: 'in' },
      { t: 0.78, w: 1, arm: [-0.85, 0.3], lean: 0.52, yaw: -0.68, wp: 0.85, off: 0.5, ease: 'out' },
      { t: 1,    w: 0, arm: [-0.8, 1.3], lean: 0,     yaw: 0,     wp: 0,    off: 0, ease: 'smooth' },
    ],
  },
};

/**
 * Ranged recoil: each shot adds `kick` to a spring (the weapon arm rises, the torso leans back a little, the weapon tips up),
 * which settles back with natural frequency `freq` (rad/s) and damping ratio `damp`. Rapid fire stacks up to `cap` times a
 * single kick. Per weapon: kick (rad of the shoulder), lean (rad of torso per rad of kick), wp (rad of weapon pitch per rad
 * of kick), head (rad of head pitch per rad of kick). Weapons not listed use `default`; `none: true` is no recoil.
 */
export const RECOIL = {
  freq: 26, damp: 0.55, cap: 2.2,
  armElbow: 0.5,            // elbow bend per rad of kick
  default: { kick: 0.06, lean: 0.25, wp: 1.1, head: 0.5 },
  weapons: {
    pistol:   { kick: 0.1,  lean: 0.25, wp: 1.2, head: 0.5 },
    carbine:  { kick: 0.09, lean: 0.25, wp: 1.0, head: 0.4 },
    scatter:  { kick: 0.26, lean: 0.4,  wp: 1.3, head: 0.7 },
    rail:     { kick: 0.34, lean: 0.5,  wp: 1.4, head: 0.9 },
    launcher: { kick: 0.3,  lean: 0.5,  wp: 1.0, head: 0.8 },
    cannon:   { kick: 0.3,  lean: 0.5,  wp: 1.0, head: 0.8 },
    grenade:  { kick: 0.12, lean: 0.2,  wp: 0.4, head: 0.2 },
    mender:   { none: true },
  },
};

/**
 * Hit flinch. The damage share of the victim's maximum health (drop / max hp) picks an amplitude between `min` and `max`
 * (full at `full`); the reaction rises in `attack` s and decays with time constant `decay` s (gone after about `dur`). It is
 * added to the walking pose and never touches the legs, so the character keeps running. The direction comes from where the
 * attacker is: the torso is pushed away from it (front hit: back, left hit: to the right), and the head and arms snap.
 */
export const FLINCH = {
  min: 0.3, max: 1.0, full: 0.3,
  attack: 0.045, decay: 0.12, dur: 0.5,
  fromAge: 0.8,             // s an attacker position still counts for a health drop
  lean: 0.22, sway: 0.14, yaw: 0.26, head: 0.34, arm: 0.4, elbow: 0.25,
};

/**
 * Death (per race: the heavy Graven goes down slowly and hits hard, the floaty Lumen drifts, the Kestrel is quick):
 *   delay      s of reaction before the fall starts (the knees give a moment earlier)
 *   buckle     s for the legs to give way
 *   fall       s the body takes to topple (accelerating, like gravity)
 *   end        final tilt about the feet (rad; 1.5 = lying)
 *   bounce     rebound on landing (share of the tilt) and the time it rings
 *   lift       m the body is lifted off the ground when lying (its thickness)
 *   limp       how far the arms and the head let go (rad scale)
 *   kneel      how far the legs fold (rad scale of hip and knee)
 */
export const DEATH = {
  default: { delay: 0.08, buckle: 0.35, fall: 0.55, end: 1.5, bounce: 0.05, ring: 0.3, lift: 0.1, limp: 1, kneel: 1 },
  races: {
    terran:  {},
    graven:  { delay: 0.14, buckle: 0.5, fall: 0.8, bounce: 0.08, ring: 0.35, kneel: 1.15, limp: 0.8 },
    lumen:   { delay: 0.1, buckle: 0.5, fall: 0.95, bounce: 0.03, ring: 0.5, limp: 1.3 },
    kestrel: { delay: 0.05, buckle: 0.25, fall: 0.45, bounce: 0.06, ring: 0.25, kneel: 0.9 },
  },
  // The limp pose reached with `buckle` (added to the walking pose frozen at the moment of death).
  pose: { hip: -0.5, knee: 0.9, shoulder: 0.9, shoulderOpp: 0.4, elbow: -0.6, head: 0.5, lean: 0.35 },
  // Fall direction when nobody is known to have hit the body: onto its back (local x, z).
  fallback: [0, -1],
  fromAge: 2,               // s: an attacker's position that old no longer decides the direction of the fall
};
