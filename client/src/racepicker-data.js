// Race picker preview: modes, speeds and the pure stepping logic (tested in tests/racepicker-preview.test.js).
// Speeds are the real in-game ones (constants x race.speed), so the preview shows the gait the player will actually have.

import { JOG_SPEED, SPRINT_SPEED } from '../../shared/constants.js';

export const PREVIEW = {
  modes: ['idle', 'jog', 'sprint'],
  labels: { idle: 'Idle', jog: 'Jog', sprint: 'Sprint' },
  // Automatic loop (until a mode button is pressed): seconds per mode, in preview time.
  cycle: [{ mode: 'idle', dur: 1.2 }, { mode: 'jog', dur: 4 }, { mode: 'sprint', dur: 3.5 }],
  easeRate: 12,        // speed follows its target like moveBody: 1 - exp(-rate dt)
  moving: 0.5,         // m/s above which the preview counts as showing motion
  slowFactor: 0.25,    // slow-motion toggle: time scale
  // Turntable (idle only): camera orbit rate rad/s; while moving the camera eases to the 3/4 side view.
  turnRate: 0.5,
  sideAngle: 1.05,     // camera azimuth from the facing direction (+z), rad (about 60 deg: 3/4 front-side)
  camEase: 5,          // camera azimuth ease rate
  // Camera framing, in character heights.
  camDist: 2.7, camHeight: 0.55, lookHeight: 0.5,
  // Moving ground: stripe spacing and belt size (m).
  stripeGap: 0.6, beltLength: 7, beltWidth: 2.6,
  // Stop-and-go (M.3e): jog for `run` seconds, stand for `stand`, repeat: shows starts and stops in both gait looks.
  stopGo: { run: 1.8, stand: 1.4 },
  // The A/B comparison view: two figures side by side, each in its own half of the canvas.
};

/** The speed a mode aims for, in m/s, for a race speed multiplier. */
export function modeSpeed(mode, raceSpeed = 1) {
  if (mode === 'jog') return JOG_SPEED * raceSpeed;
  if (mode === 'sprint') return SPRINT_SPEED * raceSpeed;
  return 0;
}

export function newPreview() {
  return { auto: true, mode: 'idle', t: 0, speed: 0, slow: false, azimuth: 0, ground: 0, fixed: false };
}

/** Target speed of the stop-and-go mode at preview time t: jog first, then stand, repeating. */
export function stopGoSpeed(t, raceSpeed = 1, P = PREVIEW) {
  const period = P.stopGo.run + P.stopGo.stand;
  return (((t % period) + period) % period) < P.stopGo.run ? modeSpeed('jog', raceSpeed) : 0;
}

/** Mode the automatic loop is in at loop time t. */
export function cycleMode(t, cycle = PREVIEW.cycle) {
  const total = cycle.reduce((s, c) => s + c.dur, 0);
  let u = ((t % total) + total) % total;
  for (const c of cycle) { if (u < c.dur) return c.mode; u -= c.dur; }
  return cycle[0].mode;
}

/** Pick a mode by hand ('auto' resumes the loop). */
export function setMode(st, mode) {
  if (mode === 'auto') { st.auto = true; return st; }
  st.auto = false; st.mode = mode; return st;
}

/** Advance one frame of real time rawDt. Returns the (slow-motion scaled) dt that should drive Character.animate. */
export function stepPreview(st, rawDt, raceSpeed = 1, P = PREVIEW) {
  const dt = rawDt * (st.slow ? P.slowFactor : 1);
  st.t += dt;
  if (st.auto) st.mode = cycleMode(st.t, P.cycle);
  const target = st.mode === 'stopgo' ? stopGoSpeed(st.t, raceSpeed, P) : modeSpeed(st.mode, raceSpeed);
  st.speed += (target - st.speed) * (1 - Math.exp(-P.easeRate * dt));
  if (Math.abs(st.speed - target) < 0.02) st.speed = target;
  // Turntable only when still; otherwise settle on the side view (shortest way round).
  const moving = st.fixed || st.mode !== 'idle' || st.speed > P.moving;
  if (!moving) st.azimuth += rawDt * P.turnRate;
  else {
    const tau = Math.PI * 2;
    const d = ((P.sideAngle - st.azimuth) % tau + tau + Math.PI) % tau - Math.PI;
    st.azimuth += d * (1 - Math.exp(-P.camEase * rawDt));
  }
  st.ground = (st.ground + st.speed * dt) % P.stripeGap;
  return dt;
}
