// Looks and texts of guard, committed swings and the Duel Yard (systems/guard.js, systems/duel.js). Rules: shared/game/guard-data.js.

export const GUARD_UI = {
  strike: 0.58,             // share of a swing animation at which the blow falls (the 'in' key of SWING.keys): sets the animation's speed
  viewStrike: 0.6,          // the same for the first-person swing
  resend: 60,               // ms between tries while a button is held and the match has not answered
  camera: { zoom: 0, shoulder: 1.25, pitch: 0 },   // a duel starts in first person, where nothing hides the rival's windup; the wheel zooms out to a view over the right shoulder (m)
  panel: { radius: 0.95, height: 1.5, y: 0.35, fresh: 0.26, held: 0.1, first: 0.1, flash: 0.7, flashFor: 180 },   // the light screen of a guard; opacity: fresh, held too long, seen from inside
  colors: { fresh: '#7fe9ff', held: '#ff9a4d', light: '#e8f6ff', heavy: '#ff7a2e' },
  glint: { every: 70, light: 0.35, heavy: 0.75 },        // ms between glints on a blade that is winding up, and their size
  stars: 420,               // ms between the rings over a staggered head
  cue: 900,                 // ms a word under the crosshair stays
  text: {
    guarded: 'Guarded! Strike now',
    held: 'Guard held too long: no stagger',
    heldFoe: 'Softened: the guard was old',
    staggered: 'Staggered!',
    broke: 'Guard broken! Strike now',
    broken: 'Your guard was broken',
    stop: 'Your guard break was interrupted',
    stopped: 'Interrupted!',
  },
};

export const DUEL_UI = {
  lunge: { code: 'KeyF', label: 'F' }, breaker: { code: 'KeyE', label: 'E' }, level: { code: 'KeyJ', label: 'J' },
  text: {
    help: 'LMB swing · RMB guard (time it) · E guard break · F lunge · Shift sprint · Wheel view · J rival level · Esc menu',
    ready: 'Ready', fight: 'Fight!', won: 'Duel won', lost: 'Duel lost', double: 'Both fall',
    goal: (n, of) => (n < of ? `Duel ${n + 1} of ${of}` : `Duel ${n + 1}`),
    streak: (n) => `${n} in a row`,
  },
  wall: { color: '#8d98a6', clear: 3, glow: '#262d38', edge: '#7fe9ff', edgeHeight: 0.06 },
  floor: { color: '#7fe9ff', opacity: 0.5, width: 0.14 },
};
