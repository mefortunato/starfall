// Swing assist (DESIGN §16.9): a small help for people who do not play first-person games. While a swing winds up, the view
// leans toward the enemy the swing was started at, if that enemy was already roughly in front and about in reach. It is slow
// (an enemy who circles or vaults past still gets away), it never moves the view between swings, it stops when the mouse
// pulls the other way, and the options screen turns it off. Pure step logic (no DOM, no three.js) so tests can drive it;
// controls.js feeds it the live state and applies the returned yaw change. Tunables: controls-data.js.

import { CONTROLS } from './controls-data.js';

export const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** The yaw that makes the soldier face (tx, tz) from (x, z); the forward vector is (-sin yaw, -cos yaw). */
export const yawToward = (x, z, tx, tz) => Math.atan2(-(tx - x), -(tz - z));

export const newSwingAssist = () => ({ swing: null, id: null, rest: 0 });

/**
 * The enemy a swing is meant for: of those within reach + slack and the cone, the one closest to the middle of the view.
 * me: { x, y, z, yaw }; list: [{ id, x, y, z, radius }]; sees(e) → bool, asked last.
 */
export function pickSwingTarget(me, list, reach, sees = () => true, cfg = CONTROLS.swingAssist) {
  return list.map((e) => ({ e, off: Math.abs(wrap(yawToward(me.x, me.z, e.x, e.z) - me.yaw)), d: Math.hypot(e.x - me.x, e.y - me.y, e.z - me.z) - (e.radius ?? 0) }))
    .filter((c) => c.off <= cfg.cone && c.d <= reach + cfg.slack).sort((a, b) => a.off - b.off).find((c) => sees(c.e))?.e.id ?? null;
}

/**
 * One frame. `s` is the state from newSwingAssist(); `dt` seconds; `i` the inputs:
 *   enabled    the option is on and I am a living soldier
 *   swing      a value that names the swing winding up now (its start time), or null
 *   turned     rad the mouse turned the view this frame
 *   pick()     the enemy the swing is meant for (an id or null); asked once, when a swing starts
 *   error(id)  yaw still to turn to face it (rad, signed), or null when it is gone
 * Returns the yaw change to apply this frame.
 */
export function stepSwingAssist(s, dt, i, cfg = CONTROLS.swingAssist) {
  s.rest = Math.max(0, s.rest - dt);
  if (!i.enabled || i.swing === null) { s.swing = s.id = null; return 0; }
  if (s.swing !== i.swing) { s.swing = i.swing; s.id = i.pick(); }
  if (s.id === null) return 0;
  const err = i.error(s.id);
  if (err === null || Math.abs(err) > cfg.cone) { s.id = null; return 0; }   // gone, or it got past me: that swing is on its own
  if (Math.abs(i.turned) > cfg.mouse && Math.sign(i.turned) !== Math.sign(err)) s.rest = cfg.rest;
  if (s.rest > 0) return 0;
  return Math.sign(err) * Math.min(Math.max(0, Math.abs(err) - cfg.dead), cfg.rate * dt);
}
