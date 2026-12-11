// Bots and Redeploy (R.1): a bot standing at a spawn structure, out of combat and not on a services trip, redeploys to the
// spawn point nearest its goal when that is clearly closer than it is now (BOT_REDEPLOY). Rules in redeploy-data.js.

import { BOT_REDEPLOY as B, REDEPLOY as R } from './redeploy-data.js';

const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export function thinkRedeploy(bot) {
  const m = bot.m, p = bot.p, rd = m.redeploy, now = m.time;
  if (!rd || !p.alive || rd.channeling(p) || now - (bot.redeployAt ?? -1e9) < B.retry) return;
  if (bot.trip || bot.vault || bot.threats > 0 || bot.inFight() || p.credits < R.cost + B.reserve || rd.cooldownLeft(p) > 0) return;
  if (!rd.here(p)) return;
  const g = bot.goal();
  if (!g) return;
  let best = null, bd = Infinity;
  for (const id of rd.options(p)) {
    const s = m.structures.get(id);
    const d = flat(s, g);
    if (d < bd) { bd = d; best = s; }
  }
  if (!best || flat(p.pos, g) - bd < B.minGain) return;
  bot.redeployAt = now;
  rd.start(p, best.id);
}
