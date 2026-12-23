// How bots play their profession's extra (DESIGN §17.20) and answer other people's. Used by the Duel Yard's opponent (bot-duel.js)
// and by bots in a normal match (bots.js). Numbers: EXTRA_BOT in extras-data.js. Pure choices; the rules are the match's own.

import { ACTION_BY_ID, EXTRA_BOT as B, EXTRA_FX, EXTRAS } from './extras-data.js';
import { offAngle } from './systems/guard.js';

const lerp = ([a, b], k) => a + (b - a) * k;

/** Does this move fit the moment? v: { m, p, foe, d, up (the foe's guard is up), open (the foe stands staggered) }. */
const FITS = {
  'extra.aegis.shockwave': (v) => v.d < B.shockwave.within && !v.open && (v.up || v.d > 2),
  'extra.aegis.chain': (v) => v.d > B.chain.from && v.d < B.chain.to && !v.up,
  'extra.lifewright.envenom': (v) => v.d < B.envenom.within && !v.m.extras.coated(v.p),
  'extra.lifewright.lethargy': (v) => v.d < B.lethargy.within && !v.m.extras.slowed(v.foe) && v.m.extras.coated(v.p),
};

/** Per tick, for a bot free to act: use a move on enemy soldier `foe` at distance d. True when it did. */
export function useExtra(m, p, foe, d, skill, dt) {
  const E = m.extras, n = E?.rank(p) ?? 0;
  if (!n || m.rnd() >= lerp(B.eager, skill) * dt) return false;
  const f = m.guard.of(foe), v = { m, p, foe, d, up: f.guardAt !== null, open: m.guard.staggered(foe) };
  for (const id of EXTRAS[E.prof(p)].actions.slice(0, n)) {
    if (E.charge(p) < ACTION_BY_ID[id].charge || !FITS[id]?.(v) || offAngle(p.pos, p.yaw, foe.pos) > 0.25) continue;
    if (E.use(p, id) === null) return true;
  }
  return false;
}

/** Is a foe winding up a Shockwave that would hit p? Returns when to jump (match time), or null. */
export function slamJump(m, p, foe, d) {
  const s = m.guard.of(foe).swing;
  if (s?.kind !== 'slam' || d > EXTRA_FX.shockwave.range + 1 || offAngle(foe.pos, foe.yaw, p.pos) > EXTRA_FX.shockwave.arc + 0.3) return null;
  return s.impact - B.jumpAt;
}
export const dodgeChance = (skill) => lerp(B.dodge, skill);
