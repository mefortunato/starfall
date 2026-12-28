// Aiming, client side (DESIGN §17.17): the numbers and texts of the crosshair, the hit markers and the hint line. The rules
// (damage bonus, rewind) are the server's, in shared/game/aim-data.js; the client only reads them from welcome.sys.aim. Pure
// helpers are in aim-ui-logic.js.

export const AIM_UI = {
  // Firing.
  fireMargin: 0.015,        // s added after every predicted shot, so jitter does not make the server drop the next one for its rate
  pressBuffer: 0.15,        // s a click on a single-fire weapon waits for the weapon to be ready
  weaponRangeFallback: 80,  // m: the predicted tracer's length when the weapon's range is unknown
  // Hit markers (the crosshair's X) and how long each shows (ms).
  marker: { hit: 140, head: 260, kill: 420 },
  killAttributeMs: 400,     // a death counts as my kill when my last hitscan hit on it was this recent (creatures: when the event names no killer, or names me)
  mergeMs: 70,              // hits of one shot (scatter pellets) arrive within this: one marker, one number
  // Windows that need the mouse cursor (CSS selectors): while one is open the pointer is free and nothing fires.
  panels: ['.ab-book', '.pp-backdrop', '.cb-backdrop', '#game-menu', '.inv-backdrop', '.svc-panel', '.lk-panel', '.vt-panel', '.rdp-panel'],
  text: { clickToLock: 'Click to aim' },
  // The bottom hint line of a soldier (hud.js shows it). Parts are joined with ' · '; {key} parts are
  // filled from the live key bindings (aim-ui-logic.js aimHelp); a part whose key is unbound is left out.
  help: {
    look: 'Mouse look',
    fire: 'LMB attack (hold)',
    guard: 'RMB guard',
    mark: (k) => `${k} mark a target`,
    reload: (k) => `${k} reload`,
    view: 'Wheel view',
    actions: '1-9 actions',
    release: 'Esc release mouse',
  },
};
