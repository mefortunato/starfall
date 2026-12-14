// Aim mode, client side (DESIGN §17.17, work package A.2): the numbers and texts of the toggle, the crosshair and the hit
// markers. The rules (damage bonus, switch delay, rewind) are the server's, in shared/game/aim-data.js; the client only
// reads them from welcome.sys.aim. Pure helpers are in aim-ui-logic.js.

/** Default toggle key (rebindable as the `aimMode` command in the key screen). Alt+` : the bare ` is the command menu. */
export const AIM_KEY = 'Alt+Backquote';

export const AIM_UI = {
  // Firing.
  fireMargin: 0.015,        // s added after every predicted shot, so jitter does not make the server drop the next one for its rate
  pressBuffer: 0.15,        // s a click on a single-fire weapon waits for the weapon to be ready
  weaponRangeFallback: 80,  // m: the predicted tracer's length when the weapon's range is unknown
  // Hit markers (the crosshair's X) and how long each shows (ms).
  marker: { hit: 140, head: 260, kill: 420 },
  killAttributeMs: 400,     // a death counts as my kill when my last hitscan hit on it was this recent (creatures: when the event names no killer, or names me)
  mergeMs: 70,              // hits of one shot (scatter pellets) arrive within this: one marker, one number
  // The toggle button's texts.
  button: { label: 'Aim', tab: 'TAB', aim: 'AIM', forced: 'AIM' },
  text: {
    pending: (to, s) => `${to ? 'Aim mode' : 'Tab-target mode'} in ${s.toFixed(1)} s`,
    entered: 'Aim mode: left button fires, A and D strafe, the mouse turns',
    left: 'Tab-target mode',
    cancelled: 'Mode switch cancelled',
    refused: {
      forced: 'This match does not let you change the combat mode',
      role: 'Only soldiers have a combat mode',
      casting: 'Finish your cast first',
      same: 'Already in that mode',
    },
    refusedFallback: 'Cannot change the combat mode now',
    notAllowedTab: 'This match is tab-target only',
    notAllowedAim: 'This match is aim mode only',
    clickToLock: 'Click to aim',
    touchNote: 'Aim mode needs a mouse: on a touch screen it only turns the first-person view and crosshair on (untuned)',
    title: (key, state) => `Aim mode: ${state}${key ? ` (${key})` : ''}. First person, left button fires, A and D strafe.`,
  },
  // The bottom hint line in aim mode (hud.js shows it instead of the normal line). Parts are joined with ' · '; {key} parts are
  // filled from the live key bindings (aim-ui-logic.js aimHelp); a part whose key is unbound is left out.
  help: {
    look: 'Mouse look',
    fire: 'LMB fire',
    strafe: (l, r) => `${l}/${r} strafe`,
    tab: (k) => `${k} tab mode`,
    reload: (k) => `${k} reload`,
    actions: '1-9 actions',
    release: 'Esc release mouse',
  },
  toastMs: 2600,
};
