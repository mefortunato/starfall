// What a swing's log (tools/swing-view.mjs) says about the arm: joints against a real arm's range, and how smoothly things move.

/** When the first swing of a capture starts (s): time for the stance to settle before it. */
export const SWING_START = 0.5;
/** A real arm holding a weapon, degrees: [least, most]. Grip range is smaller than the free range (a fist loses flexion). */
export const RANGE = { flex: [-55, 45], radial: [-35, 22], roll: [-85, 85] };

const sub = (a, b) => a.map((x, i) => x - b[i]), len = (a) => Math.hypot(...a);
/** Velocities between samples (units per s) of a list of points or numbers. */
export const rate = (xs, dt) => xs.slice(1).map((x, i) => (Array.isArray(x) ? sub(x, xs[i]).map((v) => v / dt) : (x - xs[i]) / dt));
const max = (xs) => xs.reduce((a, b) => Math.max(a, b), -Infinity);

/** One line per arm for a move: extremes of the joints, the fastest wrist and elbow, and the peak acceleration of the hand (m/s², a jerkier hand has more). */
export function summary(id, log, m) {
  const rows = [], dt = log[1].t - log[0].t, from = log.filter((r) => r.t >= SWING_START - 0.05);
  for (const k of ['r', 'l']) {
    const xs = from.filter((r) => r[k]).map((r) => r[k]); if (xs.length < 5 || (k === 'l' && id.endsWith('fp') && !/heavy|guard/.test(id))) continue;
    const span = (n) => `${Math.round(Math.min(...xs.map((x) => x[n])))}..${Math.round(max(xs.map((x) => x[n])))}`, hand = rate(xs.map((x) => x.hand), dt), acc = rate(hand, dt).map(len);
    const over = Object.entries(RANGE).map(([n, [lo, hi]]) => xs.filter((x) => x[n] < lo || x[n] > hi).length).reduce((a, b) => a + b, 0);
    rows.push({ id: `${id} ${k}`, flex: span('flex'), radial: span('radial'), roll: span('roll'), skin: span('skin'), elbow: span('elbow'), over, 'wrist °/s': Math.round(max([...rate(xs.map((x) => x.flex), dt), ...rate(xs.map((x) => x.radial), dt)].map(Math.abs))), 'roll °/s': Math.round(max(rate(xs.map((x) => x.roll), dt).map(Math.abs))), 'elbow m/s': +max(rate(xs.map((x) => x.elbowAt), dt).map(len)).toFixed(1), 'hand m/s': +max(hand.map(len)).toFixed(1), 'acc': Math.round(max(acc)), still: hand.filter((v) => len(v) < 0.15).length });
  }
  return rows;
}
