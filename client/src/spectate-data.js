// Spectating (DESIGN §17.23): the camera's numbers and the words of its screen. The rules of who may watch, and how far behind the
// match, are the server's (server/spectate.js); the maths is spectate-logic.js, the running part systems/spectate.js.

export const SPECTATE_VIEW = {
  sens: 0.0022,            // rad per pixel of mouse-look
  follow: {
    dist: 5.5, min: 2.5, max: 18, zoomStep: 1.15,   // m behind the player; the wheel multiplies or divides
    pitch: -0.24,          // rad: the resting tilt (looking down a little over the shoulder)
    pitchFromAim: 0.45,    // how much of the player's own up and down aim the camera takes over
    pitchMin: -1.3, pitchMax: 0.7,
    turnRate: 7,           // 1/s: how quickly the camera swings behind the player
    moveRate: 14,          // 1/s: how quickly it catches up with them
    snap: 25,              // m: further than this (a respawn, another player) is a cut, not a glide
    pivot: 1.05,           // camera pivot above the feet, as a fraction of the body's height
    orbitHold: 2.5,        // s after your last mouse move before the view swings back behind the player
    orbitReturn: 2,        // 1/s: how quickly it does
    wall: 0.4, minDist: 0.8, pullIn: 25, pullOut: 5, floor: 0.6,
  },
  free: {
    speed: 28, min: 6, max: 160, wheelStep: 1.25,   // m/s; the wheel changes it
    fast: 3,               // times faster with Shift
    ease: 9,               // 1/s: how quickly the camera gets going and stops
    pitchMin: -1.5, pitchMax: 1.5,
    floor: 1.2, ceiling: 260,   // m above the ground
    radius: 1.05,          // of the map's radius
    mapHeight: 45,         // m above the ground after a click on the minimap
  },
  lostAfter: 0.5,          // s a followed player may be missing before the view goes on to the next one
  gap: 1000,               // ms without a snapshot after which the clock starts afresh (the broadcast stood still)
};

/** Client systems that run for a spectator: those that draw the world. The others are a player's own tools. */
export const SPECTATOR_SYSTEMS = ['gameMenu', 'spectate', 'stats', 'inventory', 'aliens', 'escalation', 'outposts', 'pets', 'melee', 'camps', 'audio', 'gathering', 'workers', 'warband', 'starfall', 'fields', 'guard', 'extras'];

export const SPECTATE_TEXT = {
  live: 'Spectating · live',
  behind: (s) => `Spectating · ${s} s behind`,
  hold: (s) => `A player has joined this battle. To keep it fair, the broadcast now runs behind: back in ${s} s.`,
  free: 'Free camera',
  down: 'Down · waiting to respawn',
  commander: 'Commander',
  nobody: 'Nobody on the field yet',
  keysFollow: '← → or click: change player · 1-0: pick · F: which team · Space: free camera · wheel: distance · Tab: scores',
  keysFree: 'W A S D: fly · E Q: up, down · Shift: fast · wheel: speed · ← →: back to a player · Space: follow · Tab: scores',
  look: 'Click the view to look around with the mouse · Esc releases it',
  filter: { all: 'Both teams', team: (name) => `${name} only` },
  welcome: 'You are watching. Nobody in the battle sees you here.',
  won: (name) => `${name} wins`,
  againSolo: 'Watch another',
};
