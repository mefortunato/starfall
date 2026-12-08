// Bots gather ore (N.6a, DESIGN §17.7): a poor team's volunteers walk to a seam on their side, use the Gather action until full,
// carry the load to the stronghold and are paid there (systems/gathering.js delivers on arrival). Numbers: bots-roles-data.js
// BOT_GATHER. Decided on the bot's think cadence (bots.js update); the movement reads the goal roleGoal asks gatherGoal for.
// bot.gather = { phase: 'go' | 'back', seam, since, x, z } while a job is on. Deterministic: no randomness (a bot's volunteering
// is a fixed roll on its id).

import { BOT_GATHER as G } from './bots-roles-data.js';
import { GATHER_ID, ECONOMY as E } from './economy-data.js';
import { STRUCTURES } from './data.js';
import { PROFESSIONS } from './professions-data.js';

const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const hpShare = (o) => (o && o.maxHp > 0 ? o.hp / o.maxHp : 1);

/** The weight a bot volunteers with: its profession's role plus its style (data); the roll is a fixed fraction of its id. */
export function gatherWeight(bot) {
  const role = PROFESSIONS[bot.p.prof]?.role;
  return (G.roleWeight[role] ?? 0) + (G.styleWeight[bot.style] ?? 0);
}
export const gatherRoll = (id) => (Math.abs(Math.imul(Number(id) | 0, 2654435761)) % 1000) / 1000;
export const volunteers = (bot) => gatherRoll(bot.p.id) < gatherWeight(bot);

const jobs = (m, team) => { let n = 0; for (const q of m.players.values()) if (q.team === team && q.bot?.gather) n++; return n; };

function pickSeam(bot) {
  const m = bot.m, p = bot.p, home = m.teams[p.team].stronghold;
  let best = null, bs = Infinity;
  for (const s of m.gathering.seams) {
    if (s.side !== p.team || !G.kinds.includes(s.kind) || s.stock < E.kinds[s.kind].chunk) continue;
    if (flat(s, home) > G.maxDist) continue;
    if (bot.enemiesNear(s.x, s.z, G.safe).length) continue;
    const score = flat(s, p.pos) - s.stock * G.richness;
    if (score < bs) { bs = score; best = s; }
  }
  return best;
}

/** The point beside the stronghold on the side the bot comes from, inside the delivery range. */
function homePoint(m, p) {
  const home = m.teams[p.team].stronghold;
  const dx = p.pos.x - home.x, dz = p.pos.z - home.z, l = Math.hypot(dx, dz) || 1;
  const r = STRUCTURES[home.type].radius + G.homeOffset;
  return { x: home.x + dx / l * r, z: home.z + dz / l * r };
}

function toHome(bot, job) {
  const at = homePoint(bot.m, bot.p);
  job.phase = 'back'; job.x = at.x; job.z = at.z; job.since = bot.m.time;
}
function end(bot) { bot.gather = null; bot.gatherAt = bot.m.time; }

/** On each bot think: start, advance or end a gather job. */
export function thinkGather(bot) {
  const m = bot.m, p = bot.p, g = m.gathering, now = m.time;
  if (!g?.on) { bot.gather = null; return; }
  const home = m.teams[p.team]?.stronghold;
  const job = bot.gather;
  if (!p.alive || !home || home.hp <= 0 || !m.structures.has(home.id)) { bot.gather = null; return; }
  const carried = g.carryOf(p);

  if (job) {
    if (bot.guard || bot.hunt?.party || bot.camp) { if (carried >= 1 && job.phase === 'go') toHome(bot, job); else if (carried < 1) end(bot); return; }
    if ((bot.threats > 0 || bot.inFight()) && job.phase === 'go') { if (carried >= 1) toHome(bot, job); else end(bot); return; }
    if (now - job.since > G.giveUp) { if (carried >= 1 && job.phase === 'go') toHome(bot, job); else end(bot); return; }
    if (job.phase === 'back') {
      if (carried < 1) end(bot);
      return;
    }
    const seam = job.seam;
    if (g.full(p)) { toHome(bot, job); return; }
    if (seam.stock < 1) { if (carried >= G.minLoad) toHome(bot, job); else end(bot); return; }
    if (flat(p.pos, seam) <= E.gather.range - 0.5 && !m.actions.casting(p) && g.canGather(p) === null && m.actions.readyAt(p, GATHER_ID) <= now) {
      const err = m.actions.use(p, GATHER_ID);
      if (!err) bot.roleStats.gathers = (bot.roleStats.gathers ?? 0) + 1;
    }
    return;
  }

  // Start a job?
  if (now < G.minTime || now - (bot.gatherAt ?? -1e9) < G.cooldown || now - (bot.gatherCheckAt ?? -1e9) < G.checkEvery) return;
  bot.gatherCheckAt = now;
  if (m.teams[p.team].flux >= G.poorFlux) return;
  if (bot.inFight() || bot.threats > 0 || bot.trip || bot.guard || bot.hunt || bot.camp || bot.equipAt || hpShare(p) < G.minHp) return;
  if (m.over || m.lateGame || bot.cmd || !volunteers(bot) || jobs(m, p.team) >= G.maxPerTeam) return;
  if (m.actions?.casting(p)) return;
  if (carried >= 1) { bot.gather = { phase: 'back', seam: null, since: now, ...homePoint(m, p) }; return; } // picked up a drop: deliver it
  const seam = pickSeam(bot);
  if (!seam) return;
  bot.gather = { phase: 'go', seam, since: now, x: seam.x, z: seam.z };
  bot.roleStats.gatherJobs = (bot.roleStats.gatherJobs ?? 0) + 1;
}

/** The goal the job gives (roleGoal), or null. */
export function gatherGoal(bot) {
  const j = bot.gather;
  if (!j) return null;
  if (j.phase === 'back') return { kind: 'point', x: j.x, z: j.z, trip: true, gather: true };
  return { kind: 'point', x: j.seam.x, z: j.seam.z, gather: true };
}
