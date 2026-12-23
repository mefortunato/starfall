// How bots play their profession's extra (DESIGN §17.20) and answer other people's. Used by the Duel Yard's opponent (bot-duel.js)
// and by bots in a normal match (bots.js). Numbers: EXTRA_BOT in extras-data.js. Pure choices; the rules are the match's own.

import { ACTION_BY_ID, EXTRA_BOT as B, EXTRA_FX, EXTRAS } from './extras-data.js';
import { COMBAT } from './combat-data.js';
import { offAngle } from './systems/guard.js';

const lerp = ([a, b], k) => a + (b - a) * k;

/** Does this move fit the moment? v: { m, p, foe, d, up (the foe's guard is up), swing (s until the foe's blow lands, or 0), open (the foe stands staggered) }. */
const FITS = {
  'extra.aegis.shockwave': (v) => v.d < B.shockwave.within && !v.open && (v.up || v.d > 2),
  'extra.aegis.chain': (v) => v.d > B.chain.from && v.d < B.chain.to && !v.up,
  'extra.lifewright.envenom': (v) => v.d < B.envenom.within && !v.m.extras.coated(v.p),
  'extra.lifewright.lethargy': (v) => v.d < B.lethargy.within && !v.m.extras.slowed(v.foe) && v.m.extras.coated(v.p),
  'extra.ravager.vault': (v) => v.d > B.vault.from && v.d < B.vault.to && !v.open && (v.up || v.swing > EXTRA_FX.vault.windup),
  'extra.ravager.veil': (v) => v.d > B.veil.from && !v.m.extras.veiled(v.p),
  'extra.herald.standard': (v) => v.d < B.standard.within && !v.m.extras.banner(v.p),
  'extra.herald.hold': (v) => v.d > B.hold.from && v.d < B.hold.to && !v.m.extras.rooted(v.foe) && (!!v.m.extras.banner(v.p) || v.m.extras.charge(v.p) > B.hold.spare),
  'extra.beastcaller.pounce': (v) => !v.up && !v.open && v.m.extras.preyOf(v.p) === v.foe,
  'extra.dronewright.tripwire': (v) => v.d > B.tripwire.from && v.d < B.tripwire.to && v.m.extras.wires(v.p) < EXTRA_FX.tripwire.most,
};

/** Per tick, for a bot free to act: use a move on enemy soldier `foe` at distance d. True when it did. */
export function useExtra(m, p, foe, d, skill, dt) {
  const E = m.extras, n = E?.rank(p) ?? 0;
  if (!n || m.rnd() >= lerp(B.eager, skill) * dt) return false;
  const f = m.guard.of(foe), v = { m, p, foe, d, up: f.guardAt !== null, swing: f.swing && !f.swing.landed ? f.swing.impact - m.time : 0, open: m.guard.staggered(foe) };
  for (const id of EXTRAS[E.prof(p)].actions.slice(0, n)) {
    if (!id) continue;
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

/** Out of sight for bot p: an enemy under a Veil (or a cloak) that is not close. */
export const unseen = (m, foe, d) => d > COMBAT.cloakReveal && !!m.abilities?.isCloaked?.(foe);

/** Where a veiled bot walks: around the foe, to their back. Null when it is not veiled or is there already. */
export function stalk(m, p, foe, d) {
  if (!m.extras?.veiled(p) || offAngle(foe.pos, foe.yaw, p.pos) > 2.2) return null;
  const a = Math.atan2(p.pos.x - foe.pos.x, p.pos.z - foe.pos.z), back = foe.yaw, turn = Math.atan2(Math.sin(back - a), Math.cos(back - a));
  const to = a + Math.sign(turn || 1) * Math.min(Math.abs(turn), 0.7), r = Math.max(B.veil.ring, Math.min(d, B.veil.from + 2));
  return { x: foe.pos.x + Math.sin(to) * r, z: foe.pos.z + Math.cos(to) * r };
}
