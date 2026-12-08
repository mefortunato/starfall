// Combat face assist (DESIGN §16.8): in combat the soldier's look direction eases back toward the fighting target about
// once a second, so running stays directed at an enemy that circles. Pure step logic (no DOM, no three.js) so tests can
// drive it; controls.js feeds it the live state and applies the returned yaw change. Tunables: controls-data.js.

import { CONTROLS as C } from './controls-data.js';

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** The yaw that makes the soldier face (tx, tz) from (x, z); the forward vector is (-sin yaw, -cos yaw). */
export function yawToward(x, z, tx, tz) { return Math.atan2(-(tx - x), -(tz - z)); }

export function newFaceAssist() {
  return { wait: C.faceAssistEvery, left: 0, easeLeft: 0 };
}

/**
 * One frame. `s` is the state from newFaceAssist(); `dt` seconds; `i` the inputs:
 *   enabled        the option is on
 *   soldier        false in the commander view (or dead)
 *   rightHeld      the right mouse button is down (camera look: the assist must not turn the camera)
 *   moving         the soldier is moving (move keys or autorun): the camera is never redirected while running
 *   turnKey        a turn key is held; `orbiting` the left button drags the camera
 *   hasTarget      a fighting target exists
 *   error()        yaw still to turn to face it (radians, signed); called only when a pulse is due
 *   los()          is the fighting target in line of sight; called only when a pulse is due
 * Returns the yaw change to apply this frame (0 when nothing). Any blocker cancels a turn in progress.
 */
export function stepFaceAssist(s, dt, i, cfg = C) {
  const blocked = !i.enabled || !i.soldier || i.rightHeld || i.turnKey || i.orbiting || i.moving || !i.hasTarget;
  if (blocked) {
    s.left = 0; s.easeLeft = 0;
    if (!i.hasTarget || !i.enabled || !i.soldier) s.wait = cfg.faceAssistEvery; // a fresh fight starts a second in
    else s.wait = Math.max(0, s.wait - dt); // a look-around or turn key: the next pulse waits no longer than usual
    return 0;
  }
  s.wait -= dt;
  if (s.wait <= 0 && s.easeLeft <= 0) {
    s.wait = cfg.faceAssistEvery;
    if (i.los()) {
      const err = i.error();
      if (Math.abs(err) > cfg.faceAssistMin) {
        s.left = Math.max(-cfg.faceAssistMaxStep, Math.min(cfg.faceAssistMaxStep, err));
        s.easeLeft = cfg.faceAssistEase;
      }
    }
  }
  if (s.easeLeft <= 0) return 0;
  const k = Math.min(1, dt / s.easeLeft);
  const d = s.left * k;
  s.left -= d;
  s.easeLeft -= dt;
  if (s.easeLeft <= 0) { const rest = s.left; s.left = 0; s.easeLeft = 0; return d + rest; }
  return d;
}

export { wrap };
