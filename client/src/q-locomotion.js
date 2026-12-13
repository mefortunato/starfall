// Track Q.1b: the pure part of the Quaternius character's locomotion: which way the legs face and whether the jog plays backwards.
// No three.js here, so tests/q-locomotion.test.js can drive it with any input sequence.
//
// The free base pack has no strafe or backpedal clips. So the legs play the forward jog turned toward the direction of travel
// (never more than `maxTwist` away from the aim), and when travel is behind the player the jog plays in reverse with the legs
// turned the same way (also clamped). The offset eases toward its target and its speed is capped, so no input direction, camera
// yaw or sudden direction change can spin the body; the chest takes back the same angle (the caller distributes it over the spine).

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const follow = (dt, rate) => 1 - Math.exp(-rate * dt);

export function makeLocoState() { return { offset: 0, mode: 1, dir: 1, turning: 0 }; }

/**
 * One step. `f` and `l` are the velocity along the aim direction and to the left of it (any consistent sign for l), `dt` seconds,
 * `P` the Q_MOTION numbers. Returns the new state { offset (rad, legs yaw relative to the aim), mode (+1 forward, -1 reverse),
 * dir (smoothed -1..1 clip direction), turning (1 while the feet step round to catch up with the aim) }; `st` is not modified.
 *
 * `dAim` (Q.2, optional): how far the aim yaw turned this frame (rad). When given, a standing soldier keeps the feet planted while
 * the aim turns (the offset takes the turn), and once the legs are `turnStart` away from the aim they step round to it at
 * `turnRate` until they are within `turnStop` (turn-in-place). Left out, the legs always ease back under the aim (Q.1b).
 */
export function locoStep(st, f, l, dt, P, dAim) {
  const sp = Math.hypot(f, l);
  const hold = dAim !== undefined && P.turnStart > 0 && sp <= P.idleBelow;
  if (hold) {
    let offset = clamp(st.offset - dAim, -P.maxTwist, P.maxTwist), turning = st.turning ? 1 : 0;
    if (Math.abs(offset) > P.turnStart) turning = 1;
    if (Math.abs(offset) < P.turnStop) turning = 0;
    if (turning) { const cap = P.turnRate * dt; offset -= clamp(offset, -cap, cap); }
    return { offset, mode: 1, dir: st.dir + (1 - st.dir) * follow(dt, P.dirFollow), turning };
  }
  let target = 0, mode = st.mode;
  if (sp > P.idleBelow) {
    const th = Math.atan2(l, f);                                   // 0 = straight ahead, +-pi = straight back
    const a = Math.abs(th);
    if (mode > 0 && a > P.reverseEnter) mode = -1;
    else if (mode < 0 && a < P.reverseExit) mode = 1;
    const raw = mode > 0 ? th : th - Math.sign(th || 1) * Math.PI;   // angle of the legs' travel axis from the aim
    target = clamp(raw, -P.maxTwist, P.maxTwist) * clamp((sp - P.idleBelow) / P.twistRamp, 0, 1);
  } else mode = 1;
  let step = (target - st.offset) * follow(dt, P.turnFollow);
  const cap = P.maxTurnRate * dt;
  step = clamp(step, -cap, cap);
  const offset = clamp(st.offset + step, -P.maxTwist, P.maxTwist);
  const dir = st.dir + (mode - st.dir) * follow(dt, P.dirFollow);
  return { offset, mode, dir, turning: 0 };
}

/** Split the torso's counter-twist (-offset) over the spine bones by `share` (sums to 1). */
export function torsoTwist(offset, share) { return share.map((s) => -offset * s); }
