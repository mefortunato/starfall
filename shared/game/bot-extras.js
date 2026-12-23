// How bots play their profession's extra (DESIGN §17.20) and answer other people's. Used by the Duel Yard's opponent (bot-duel.js)
// and by bots in a normal match (bots.js). Numbers: EXTRA_BOT in extras-data.js. Pure choices; the rules are the match's own.

import { ACTION_BY_ID, EXTRA_BOT as B, EXTRA_FX, EXTRAS } from './extras-data.js';
import { COMBAT } from './combat-data.js';
import { offAngle } from './systems/guard.js';

const lerp = ([a, b], k) => a + (b - a) * k;

/** Does this move fit the moment? v: { m, p, foe, d, up (the foe's guard is up), swing (s until the foe's blow lands, or 0), open (the foe stands staggered), brawl (a battle, not a duel: leap whenever in reach) }. */
const FITS = {
  'extra.aegis.shockwave': (v) => v.d < B.shockwave.within && !v.open && (v.up || v.d > 2),
  'extra.aegis.chain': (v) => v.d > B.chain.from && v.d < B.chain.to && !v.up,
  'extra.lifewright.envenom': (v) => v.d < B.envenom.within && !v.m.extras.coated(v.p),
  'extra.lifewright.lethargy': (v) => v.d < B.lethargy.within && !v.m.extras.slowed(v.foe) && (v.brawl || v.m.extras.coated(v.p)),
  'extra.ravager.vault': (v) => v.d > B.vault.from && v.d < B.vault.to && !v.open && (v.up || v.brawl || v.swing > EXTRA_FX.vault.windup),
  'extra.ravager.veil': (v) => v.d > B.veil.from && !v.m.extras.veiled(v.p),
  'extra.herald.standard': (v) => v.d < B.standard.within && !v.m.extras.banner(v.p),
  'extra.herald.hold': (v) => v.d > B.hold.from && v.d < B.hold.to && !v.m.extras.rooted(v.foe) && (!!v.m.extras.banner(v.p) || v.m.extras.charge(v.p) > B.hold.spare),
  'extra.beastcaller.pounce': (v) => !v.up && !v.open && v.m.extras.preyOf(v.p) === v.foe,
  'extra.dronewright.tripwire': (v) => v.d > B.tripwire.from && v.d < B.tripwire.to && v.m.extras.wires(v.p) < EXTRA_FX.tripwire.most,
};

/** In a battle: the opened moves p's bot may spend on now. It picks one at random to save for, so that cheap moves do not eat the charge of dear ones. */
function choices(m, p) {
  const E = m.extras, bot = p.bot, all = EXTRAS[E.prof(p)].actions.slice(0, E.rank(p)).filter(Boolean);
  if (!all.includes(bot.wants)) bot.wants = all[Math.floor(m.rnd() * all.length)];
  return E.charge(p) >= B.spend ? all : all.filter((id) => id === bot.wants);
}

/** Per tick, for a bot free to act: use a move on enemy soldier `foe` at distance d. True when it did. */
export function useExtra(m, p, foe, d, skill, dt, brawl = false) {
  const E = m.extras, n = E?.rank(p) ?? 0;
  if (!n || m.rnd() >= lerp(B.eager, skill) * dt) return false;
  const f = m.guard.of(foe), v = { m, p, foe, d, up: f.guardAt !== null, swing: f.swing && !f.swing.landed ? f.swing.impact - m.time : 0, open: m.guard.staggered(foe), brawl };
  for (const id of brawl ? choices(m, p) : EXTRAS[E.prof(p)].actions.slice(0, n)) {
    if (!id) continue;
    if (E.charge(p) < ACTION_BY_ID[id].charge || !FITS[id]?.(v) || offAngle(p.pos, p.yaw, foe.pos) > 0.25) continue;
    if (E.use(p, id) === null) { if (brawl) p.bot.wants = null; return true; }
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

/** Moves that also serve against a creature. v: { m, p, foe (the creature), d }. */
const HUNTS = {
  'extra.aegis.shockwave': (v) => v.d < B.shockwave.within + (v.foe.radius ?? 0),
  'extra.lifewright.envenom': (v) => v.d < B.envenom.within && !v.m.extras.coated(v.p),
  'extra.herald.standard': (v) => v.d < B.standard.within && !v.m.extras.banner(v.p) && (v.m.extras.rank(v.p) < 3 || !!v.m.extras.thrall(v.p) || v.m.extras.charge(v.p) >= B.standard.spare),
  'extra.herald.hold': (v) => v.m.extras.rank(v.p) < 3 && v.d < B.hold.to && !v.foe.def?.boss,
  'extra.aegis.chain': (v) => v.d > B.chain.from && v.d < B.chain.to,
  'extra.ravager.vault': (v) => v.d > B.vault.from && v.d < B.vault.to,
  'extra.beastcaller.pounce': (v) => v.m.extras.preyOf(v.p) !== null,
  'extra.dronewright.tripwire': (v) => v.d > B.tripwire.from && v.d < B.tripwire.to && v.m.extras.wires(v.p) < EXTRA_FX.tripwire.most,
};

/** Per tick, for a bot of a normal match with target `t` (combat.resolve) and nothing better to do. */
export function extraTick(bot, t, dt) {
  const m = bot.m, p = bot.p, E = m.extras;
  if (!E || t.team === p.team || t.kind === 'structure' || !bot.seen || m.guard.staggered(p)) return;
  const d = Math.hypot(t.pos.x - p.pos.x, t.pos.z - p.pos.z);
  if (t.kind === 'player') {
    const at = slamJump(m, p, t.obj, d);
    if (at !== null && m.time >= at && p.onGround && bot.dodged !== m.guard.of(t.obj).swing) { bot.dodged = m.guard.of(t.obj).swing; if (m.rnd() < dodgeChance(bot.skill)) bot.jump = true; }
    useExtra(m, p, t.obj, d, bot.skill, dt, true);
    return;
  }
  const n = E.rank(p), facing = offAngle(p.pos, p.yaw, t.pos) < 0.3;
  if (E.prof(p) === 'herald' && n >= 3 && facing && d < B.hold.to && !E.thrall(p) && E.compellable(p, t.obj, B.weaken) && E.use(p, 'extra.herald.hold') === null) return;      // a creature worth having
  if (!n || !facing || m.rnd() >= lerp(B.eager, bot.skill) * dt) return;
  const v = { m, p, foe: t.obj, d };
  for (const id of choices(m, p)) if (HUNTS[id]?.(v) && E.charge(p) >= ACTION_BY_ID[id].charge && E.use(p, id) === null) { bot.wants = null; return; }
}
