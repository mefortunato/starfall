// Helpers for the rig files (see build-rigged.mjs).
const { sin, cos, PI, hypot } = Math;
const sub = (a, b) => a.map((v, i) => v - b[i]), dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0), unit = (a) => { const l = hypot(...a) || 1; return a.map((v) => v / l); };

/** Both sides alike: channels written once for the left and mirrored. Offsets (step_*, size_*) keep y and z, angles keep x. */
export const both = (o) => {
  const out = {};
  for (const [k, [x, y, z]] of Object.entries(o)) { out[`${k}L`] = [x, y, z]; out[`${k}R`] = k.startsWith('step_') ? [-x, y, z] : k.startsWith('size_') ? [x, y, z] : [x, -y, -z]; }
  return out;
};

/** How far point p is along a limb of joints [j0, j1, ..., tip]: one share per bone, changing over at each joint on the plane that halves its bend. */
export function chain(p, joints, ss, soft = 0.03) {
  const w = []; let left = 1;
  for (let i = 1; i < joints.length - 1; i++) {
    const n = unit(unit(sub(joints[i], joints[i - 1])).map((v, k) => v + unit(sub(joints[i + 1], joints[i]))[k])), past = ss(-soft, soft, dot(sub(p, joints[i]), n));
    w.push(left * (1 - past)); left *= past;
  }
  return [...w, left];
}

/** A walking foot at phase p (0..1): planted for `down` of the cycle, sliding back at the ground's speed, then lifted forward. { step, sole } */
export function gait(p, stride, { down = 0.56, lift = 0.07, roll = 0.35, max = 9 } = {}) {
  p = ((p % 1) + 1) % 1;
  const reach = Math.min(max, stride * down / 2);
  if (p < down) { const k = p / down, e = Math.max(0, (k - 0.75) * 4) ** 2; return { step: [0, 0.4 * lift * e, reach * (1 - 2 * k)], sole: [e * roll, 0, 0] }; }
  const k = (p - down) / (1 - down), e = k * k * (3 - 2 * k);
  return { step: [0, 0.4 * lift * (1 - k) + lift * sin(PI * k), reach * (2 * e - 1)], sole: [roll * (1 - k) ** 1.5 - 0.6 * roll * sin(PI * k * k), 0, 0] };
}

/** The feet of a four-legged gait at phase p. phases: the part of the cycle each foot is ahead: { footL, footR, ... } */
export function feet(p, phases, stride, o) {
  const out = {};
  for (const [f, ph] of Object.entries(phases)) { const g = gait(p + ph, stride, o); out[`step_${f}`] = g.step; out[`sole_${f}`] = g.sole; }
  return out;
}
export const wave = (t, ahead = 0, times = 1) => sin(2 * PI * times * (t + ahead));
export const cosine = (t, ahead = 0, times = 1) => cos(2 * PI * times * (t + ahead));
