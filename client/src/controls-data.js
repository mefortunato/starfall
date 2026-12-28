// Tunables of the soldier's movement, camera and combat UI (DESIGN §16.1). Numbers only; the logic is in
// controls.js, camera-rig.js, targeting.js, actionbar.js and combat-text.js.

export const CONTROLS = {
  // Movement (multipliers of the jog speed; the gears and the stamina meter are in shared/game/stamina-data.js)
  backScale: 0.6,        // backpedalling
  strafeScale: 0.8,      // strafing
  jump: { early: 0.13, late: 0.1 },   // s: a jump pressed this long before landing or after running off an edge still counts (jump-assist.js)
  // Mouse
  sens: 0.0022,          // rad per pixel of mouse-look
  // Camera
  zoomMin: 0,            // 0 = first person
  zoomMax: 9,            // m: furthest third-person distance (further out you would see over walls)
  zoomDefault: 0,        // a match starts in first person; the wheel zooms out
  zoomStep: 1.18,        // each wheel notch multiplies / divides the distance
  zoomFirstAt: 1.3,      // zooming in past this snaps to first person
  zoomFirstOut: 2.4,     // zooming out from first person jumps to this distance
  zoomSmooth: 10,        // 1/s: how quickly the camera follows the zoom target
  firstPersonBelow: 0.35,
  pitchMin: -1.35,       // looking down
  pitchMax: 1.3,         // looking up
  pitchDefault: -0.2,
  pivotHeight: 1.0,      // camera pivot above the feet, as a fraction of the body's height
  wallMargin: 0.45,      // m kept between the camera and a wall
  minDist: 0.6,
  shoulder: 0.75,        // m the third-person camera stands to the right, so your own back does not hide what you aim at
  shoulderFull: 2.4,     // m of camera distance from which the whole shoulder offset is used (less when a wall pushes the camera in)
  aimRange: 160,         // m: how far the crosshair's line is followed to find what it is on
  aimNear: 2.5,          // m: the attack ray never meets the crosshair's line closer than this
  // Swing assist (swing-assist.js): while my swing winds up the view leans toward the enemy it is about to miss narrowly.
  swingAssist: {
    cone: 0.85,          // rad off the view an enemy may be when the swing starts (the blow itself lands within 0.7 or so)
    slack: 0.7,          // m past the swing's reach an enemy may be (both are usually still moving)
    rate: 0.9,           // rad/s the view turns: half as fast as an enemy circling at arm's length, so it helps and never aims for you
    dead: 0.12,          // rad: close enough, the view is left alone
    mouse: 0.006,        // rad the mouse must turn away from the enemy in a frame to count as "no thanks"
    rest: 0.35,          // s the assist then stays out of the way
  },
  // Targeting and HUD
  tabCone: -1,           // cos of the widest angle from the facing direction Tab considers (-1 = all around: an enemy behind you can be tabbed to; line of sight still applies, see targeting.cycle)
  tabNear: 0.35,         // rad: a fresh press of Tab takes what is this close to the crosshair before the nearest
  tabAgain: 1.5,         // s: a press this soon after the last one goes on to the next instead
  maxPlates: 12,         // name plates drawn at once
  // The marks of the target chosen with Tab: white corner brackets.
  aimBracket: '#ffffff',
  bracketMinPx: 26,      // smallest bracket box side on screen
  bracketWidth: 0.7,     // bracket box width as a share of its height (a standing body)
  bracketPad: 6,         // px around the body
  plateRange: 70,        // m: hostile name plates show this close
  gcd: 1.0,              // s: global cooldown length shown on the bar when the server does not say
  combatLogLines: 80,
  floatLife: 1.3,        // s
  floatRise: 70,         // px
};

// Threat colour of a target's health bar by its max health relative to yours (the old "level colour").
export const THREAT = [
  { upTo: 0.4, color: '#9aa0a8', label: 'trivial' },
  { upTo: 0.9, color: '#5be07a', label: 'easy' },
  { upTo: 1.4, color: '#ffd84a', label: 'even' },
  { upTo: 3, color: '#ff9a3c', label: 'tough' },
  { upTo: Infinity, color: '#ff4a40', label: 'deadly' },
];
export const FRIENDLY_COLOR = '#5bc8ff';
export const NEUTRAL_COLOR = '#c8b8ff';

/** Action-bar slot names, in bar order. */
export const SLOT_NAMES = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'R', 'F', 'V', 'B', 'G'];
