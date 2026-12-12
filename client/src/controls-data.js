// Tunables of the soldier's movement, camera and combat UI (DESIGN §16.1). Numbers only; the logic is in
// controls.js, camera-rig.js, targeting.js, actionbar.js and combat-text.js.

export const CONTROLS = {
  // Movement (multipliers of the jog speed; the gears and the stamina meter are in shared/game/stamina-data.js)
  turnRate: 3.14,        // rad/s: A/D turn in place (about 180 deg/s)
  backScale: 0.6,        // backpedalling
  strafeScale: 0.8,      // strafing (Z/C, or A/D while the right button is held)
  // Mouse
  sens: 0.0022,          // rad per pixel of mouse-look and orbit
  clickSlop: 5,          // px: a left press that moves less than this is a click (pick a target), not an orbit
  doubleClick: 0.4,      // s between two clicks on the same target to engage it (DESIGN §16.8)
  // Camera
  zoomMin: 0,            // 0 = first person
  zoomMax: 16,           // m: furthest third-person distance
  zoomDefault: 6,
  zoomStep: 1.18,        // each wheel notch multiplies / divides the distance
  zoomFirstAt: 1.3,      // zooming in past this snaps to first person
  zoomFirstOut: 2.4,     // zooming out from first person jumps to this distance
  zoomSmooth: 10,        // 1/s: how quickly the camera follows the zoom target
  firstPersonBelow: 0.35,
  pitchMin: -1.35,       // looking down
  pitchMax: 1.3,         // looking up
  pitchDefault: -0.2,
  pivotHeight: 1.0,      // camera pivot above the feet, as a fraction of the body's height
  orbitEase: 5,          // 1/s: how fast an orbited camera swings back behind you once you move
  wallMargin: 0.45,      // m kept between the camera and a wall
  minDist: 0.6,
  // Combat face assist (face-assist.js): in combat the look direction eases toward the fighting target on a pulse
  faceAssistEvery: 1,    // s between pulses
  faceAssistEase: 0.25,  // s a pulse takes to turn
  faceAssistMaxStep: 0.7, // rad: the most one pulse turns (about 40 deg)
  faceAssistMin: 0.05,   // rad: a smaller error is left alone
  // Targeting and HUD
  tabCone: -1,           // cos of the widest angle from the facing direction Tab considers (-1 = all around: an enemy behind you can be tabbed to; line of sight still applies, see targeting.cycle)
  maxPlates: 12,         // name plates drawn at once
  // Target marks (DESIGN §16.8): the fighting target gets a ring and an "Engaged" chip, the aim white corner brackets.
  engagedRing: '#ff3b30',  // ring colour of a hostile fighting target (a friend you mend with the Mender keeps FRIENDLY_COLOR)
  aimBracket: '#ffffff',
  bracketMinPx: 26,      // smallest bracket box side on screen
  bracketWidth: 0.7,     // bracket box width as a share of its height (a standing body)
  bracketPad: 6,         // px around the body
  chipGap: 6,            // px between the bottom of the fighting target's box and its "Engaged" chip (the ring shows between)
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
