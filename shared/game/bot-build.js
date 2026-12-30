// Bots help build (N.6c, DESIGN §17.7): a soldier with the style or role for it, idle near an own construction site that has stood
// without a worker for a while, walks to it and uses the Build action (half a worker's rate) until it is finished. With no such site, a badly
// damaged structure that nobody repairs is the job (the Repair action). A few volunteers
// at most; a threat ends the job. Numbers: construction-data.js BOT_BUILD. Decided on the bot's think cadence (bots.js update); the
// movement reads the goal roleGoal asks buildGoal for. bot.build = { site (id), since, x, z } while a job is on. Deterministic: a bot's
// volunteering is a fixed roll on its id (the same trick as bot-gather.js).

import { BOT_BUILD as B } from './construction-data.js';
import { edgeDist, standPoint } from './construction.js';
import { PROFESSIONS } from './professions-data.js';

const hpShare = (o) => (o && o.maxHp > 0 ? o.hp / o.maxHp : 1);

/** The weight a bot volunteers with: its profession's role plus its style (data); the roll is a fixed fraction of its id. */
export function buildWeight(bot) {
  const role = PROFESSIONS[bot.p.prof]?.role;
  return (B.roleWeight[role] ?? 0) + (B.styleWeight[bot.style] ?? 0);
}
const buildRoll = (id) => (Math.abs(Math.imul((Number(id) | 0) + 7919, 2246822519)) % 1000) / 1000;
export const buildVolunteer = (bot) => buildRoll(bot.p.id) < buildWeight(bot);

const jobs = (m, team, site) => { let n = 0; for (const q of m.players.values()) if (q.team === team && q.bot?.build && (site === undefined || q.bot.build.site === site)) n++; return n; };
function end(bot) { bot.build = null; bot.buildAt = bot.m.time; }

/** What a bot would work on: an own site stalled for B.needStall s, else a badly damaged structure nobody repairs. */
function pickSite(bot) {
  const m = bot.m, team = bot.p.team, cs = m.construction;
  const site = nearest(bot, cs.openSites(team).filter((s) => cs.idleFor(s.id) >= B.needStall));
  if (site || m.teams[team].flux < B.repairFlux) return site;
  return nearest(bot, [...m.structures.values()].filter((s) => s.team === team && s.progress >= 1 && s.hp > 0 && hpShare(s) < B.repairBelow && !cs.repairers(s.id)));
}
/** The nearest of `list` that is near enough, safe and has room for another helper. */
function nearest(bot, list) {
  const m = bot.m, p = bot.p;
  let best = null, bd = Infinity;
  for (const s of list) {
    const d = Math.hypot(s.x - p.pos.x, s.z - p.pos.z);
    if (d > B.maxDist || d >= bd) continue;
    if (jobs(m, p.team, s.id) >= B.maxPerSite) continue;
    if (bot.enemiesNear(s.x, s.z, B.safe).length) continue;
    bd = d; best = s;
  }
  return best;
}

/** On each bot think: start, advance or end a build job. */
export function thinkBuild(bot) {
  const m = bot.m, p = bot.p, cs = m.construction, now = m.time;
  if (!cs) { bot.build = null; return; }
  const job = bot.build;
  if (!p.alive) { bot.build = null; return; }

  if (job) {
    const s = cs.job(job.site);
    if (!s || bot.threats > 0 || bot.inFight() || bot.guard || bot.hunt?.party || bot.camp || bot.cmd || now - job.since > B.giveUp) { end(bot); return; }
    const work = edgeDist(s, p.pos.x, p.pos.z) <= B.stand + 1.5 && !m.actions.casting(p) ? cs.workFor(p) : null;
    if (work?.s === s && m.actions.readyAt(p, work.id) <= now) {
      if (!m.actions.use(p, work.id)) bot.roleStats.builds = (bot.roleStats.builds ?? 0) + 1;
    }
    return;
  }

  if (now < B.minTime || now - (bot.buildAt ?? -1e9) < B.cooldown || now - (bot.buildCheckAt ?? -1e9) < B.checkEvery) return;
  bot.buildCheckAt = now;
  if (bot.inFight() || bot.threats > 0 || bot.errand || bot.trip || bot.guard || bot.hunt || bot.camp || bot.gather || bot.equipAt || hpShare(p) < B.minHp) return;
  if (m.over || m.lateGame || bot.cmd || m.teams[p.team].ai?.assault?.members.has(p.id) || !buildVolunteer(bot) || jobs(m, p.team) >= B.maxPerTeam || m.actions?.casting(p)) return;
  const s = pickSite(bot);
  if (!s) return;
  const at = standPoint(s, p.pos.x, p.pos.z, B.stand);
  bot.build = { site: s.id, since: now, x: at.x, z: at.z };
  bot.roleStats.buildJobs = (bot.roleStats.buildJobs ?? 0) + 1;
}

/** The goal the job gives (roleGoal), or null. */
export function buildGoal(bot) {
  const j = bot.build;
  if (!j || !bot.m.construction?.job(j.site)) return null;
  return { kind: 'point', x: j.x, z: j.z, gather: true }; // `gather`: walk right up to the spot and hold there (bots.js)
}
