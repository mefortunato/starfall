// How bots use the guard in a normal match (DESIGN §17.19; numbers: GUARD_BOT in guard-data.js). A bot watches the enemy
// soldiers near it; when one of them winds up a swing at it, it may answer after its reaction time by raising the guard just
// before the blow, as a person would. Swings themselves come from combat.js (tab mode) and bot-aim.js (aim mode). The Duel
// Yard's opponent has its own, sharper brain (bot-duel.js).

import { GUARD_BOT as B } from './guard-data.js';
import { offAngle } from './systems/guard.js';

const lerp = ([a, b], k) => a + (b - a) * k;

/** Per tick. Returns the soldier whose blow the bot is guarding against (it faces them and holds its own swing), or null. */
export function guardTick(bot) {
  const m = bot.m, p = bot.p, G = m.guard, t = m.time;
  if (!G) return null;
  let g = bot.ward;
  const skill = bot.skill ?? 0.5;
  if (!g || t >= g.to || !g.foe.alive) {
    if (g) { G.lower(p); bot.ward = g = null; }
    for (const q of m.players.values()) {
      if (!q.alive || q.team === p.team || q.role !== 'soldier') continue;
      const s = G.of(q).swing;
      if (!s || s.at >= t || t >= s.impact || bot.seenSwing === s) continue;
      if (Math.hypot(q.pos.x - p.pos.x, q.pos.z - p.pos.z) > s.K.reach + B.threat || offAngle(q.pos, q.yaw, p.pos) > s.K.arc + 0.4) continue;
      bot.seenSwing = s;                       // one decision per swing
      const at = Math.max(t + lerp(B.react, skill), s.impact - B.late);
      const mine = G.of(p).swing;
      if (s.K.breaks || at > s.impact - G.unit(p).guard.raise || (mine && mine.free > at) || m.rnd() >= lerp(B.read, skill)) continue;
      bot.ward = g = { foe: q, from: at, to: s.impact + B.hold };
      break;
    }
  }
  if (g && t >= g.from && G.of(p).guardAt === null && G.raise(p)) bot.ward = g = null;
  return g ? g.foe : null;
}

/** Should the bot use its guard break on soldier q now? Only on a guard that has been up for a moment. */
export function wantsBreak(bot, q) {
  const at = bot.m.guard?.of(q).guardAt ?? null;
  return at !== null && bot.m.time - at > B.heldFor && bot.m.rnd() < lerp(B.breaker, bot.skill ?? 0.5);
}
