// Looks and texts of guard, committed swings and the Duel Yard (systems/guard.js, systems/duel.js). Rules: shared/game/guard-data.js.

export const GUARD_UI = {
  holdAfter: 250,           // ms: in tab mode a left press held still this long is an attack, not a click or a camera drag
  resend: 60,               // ms between tries while a button is held and the match has not answered
  camera: { zoom: 0, shoulder: 1.25, pitch: 0 },   // a duel starts in first person, where nothing hides the rival's windup; the wheel zooms out to a view over the right shoulder (m)
  weight: [1, 1.2, 1.7],    // how much harder the picture jumps and stands still under a blow of each unit
  contact: 1.7,             // m in front of the attacker where a blow on a creature or a building shows
  // the ward: a plate of light the guard throws up. `body` in metres on the body, `view` in front of the eye; `arc` rad across; `open` s to unfold
  ward: { body: { width: 1.15, height: 1.25, y: 1.12, z: 0.62, arc: 1.5 }, view: { width: 0.86, height: 0.52, y: -0.17, z: -0.72, arc: 1.1 }, open: 0.10, close: 0.12, strength: { body: 1, view: 0.55 }, held: 0.55, ring: 0.7 },
  colors: { fresh: '#6fe3ff', held: '#ff9a4d', light: '#cfeeff', heavy: '#ff7a2e', lunge: '#cfeeff', cut: '#ffd9a0' },
  trail: { life: { light: 0.15, heavy: 0.24, lunge: 0.14 }, from: 0.16, head: 0.62, hdr: { body: 1.5, view: 1.25 }, slice: 0.10 },   // s it lasts; where on the blade (m from the grip) it starts (`head`: for a maul, only its head draws); brightness; rad per slice
  edge: { size: 0.085, light: 0.55, heavy: 1.0, lunge: 0.55, coat: 0.7, rise: 0.75 },        // the lit edge of a blade that is winding up: width m, strength, share of the windup until it is full
  punch: { freq: 17, damp: 0.55, swing: [-0.004, 0.006, 0.016], hit: 0.012, hurt: 0.045, guarded: 0.022, broken: 0.07, clashed: 0.035 },   // rad the picture jumps
  knock: { guarded: 0.10, held: 0.05, clashed: 0.16, hurt: 0.05 },               // m the blade jumps back
  lamp: { color: '#dfe9f5', power: 2.6, reach: 1.3, at: [-0.25, 0.25, 0.05] },   // a soft light on my own hands and blade; ends before it reaches anyone
  freeze: { hit: 0.06, guard: 0.09, held: 0.05, break: 0.11 },                   // s both stand still
  cue: 900,                 // ms a word under the crosshair stays
  text: {
    guarded: 'Guarded! Strike now',
    held: 'Guard held too long: no stagger',
    heldFoe: 'Softened: the guard was old',
    staggered: 'Staggered!',
    broke: 'Guard broken! Strike now',
    broken: 'Your guard was broken',
    stop: 'Your guard break was interrupted',
    stopMove: 'Your move was interrupted',
    stopped: 'Interrupted!',
  },
};

export const DUEL_UI = {
  unit: { code: 'KeyU', label: 'U' }, foeUnit: { code: 'KeyI', label: 'I' },
  lunge: { code: 'KeyF', label: 'F' }, breaker: { code: 'KeyE', label: 'E' }, level: { code: 'KeyJ', label: 'J' }, gap: { code: 'KeyO', label: 'O' },
  text: {
    help: 'LMB swing · RMB guard (time it) · E guard break · F lunge · Shift sprint · Wheel view · U your unit · I rival unit · J rival level · K your extra · L rival extra (Shift: rank) · O distance · Esc menu',
    apart: (n) => `${n} m`,
    you: 'You', foe: 'Rival',
    ready: 'Ready', fight: 'Fight!', won: 'Duel won', lost: 'Duel lost', double: 'Both fall',
    goal: (n, of) => (n < of ? `Duel ${n + 1} of ${of}` : `Duel ${n + 1}`),
    streak: (n) => `${n} in a row`,
  },
  wall: { color: '#8d98a6', clear: 3, glow: '#262d38', edge: '#7fe9ff', edgeHeight: 0.06 },
  floor: { color: '#7fe9ff', opacity: 0.5, width: 0.14 },
};
