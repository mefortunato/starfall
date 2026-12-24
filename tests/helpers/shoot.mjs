// Shooting in tests: a soldier fires the weapon in hand at a target the way a person's `shot` message does.

/** Unit vector from soldier p's eye to the middle of target id. */
export function aimAt(m, p, id) {
  const c = m.combat, eye = c.eyeOf(p), at = c.aimPoint(c.resolve(id)), v = at.map((x, i) => x - eye[i]), l = Math.hypot(...v);
  return v.map((x) => x / l);
}

/** One shot of soldier p at target id now: the result of match.aim.fire ({ ok, err?, … }). */
export const shootAt = (m, p, id) => m.aim.fire(p, m.combat.eyeOf(p), aimAt(m, p, id), m.time);

/** Hold the trigger on target id for `steps` steps of 0.05 s with nothing else moving; returns how many shots went out. */
export function holdFire(m, p, id, steps) {
  let n = 0;
  for (let i = 0; i < steps; i++) { m.time += 0.05; m.combat.tick(0.05); if (shootAt(m, p, id).ok) n++; }
  return n;
}
