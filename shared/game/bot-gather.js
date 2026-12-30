// Bots gather ore (N.6a, DESIGN §17.7): a poor team's volunteers walk to a seam on their side, use the Gather action until full,
// carry the load to the stronghold and are paid there (systems/gathering.js delivers on arrival). Numbers: bots-roles-data.js
// BOT_GATHER. Decided on the bot's think cadence (bots.js update); the movement reads the goal roleGoal asks gatherGoal for.
// bot.gather = { phase: 'go' | 'back', seam, since, x, z } while a job is on. Deterministic: no randomness (a bot's volunteering
// is a fixed roll on its id).
// N6d: the load goes to the nearest drop-off (the stronghold or a finished own Ore Depot); every team has at least
// BOT_GATHER.minVolunteers volunteers; a gatherer may take a rich camp seam when it can bring escorts along (BOT_GATHER.camp): an
// escort's job is bot.gather = { phase: 'escort', of: leader id, seam, since, x, z } (it walks to a guard spot beside the seam and
// fights what comes; tripIgnores does not apply to it).

import { BOT_GATHER as G } from './bots-roles-data.js';
import { GATHER_ID, DEPOT_ID, ECONOMY as E, DEPOT, PACKS, BOT_QUARTERMASTER as Q, BOT_ORE } from './economy-data.js';
import { STRUCTURES } from './data.js';
import { PROFESSIONS } from './professions-data.js';
import { knows } from './ai-vision.js';

const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const hpShare = (o) => (o && o.maxHp > 0 ? o.hp / o.maxHp : 1);

/** The weight a bot volunteers with: its profession's role plus its style (data); the roll is a fixed fraction of its id. */
export function gatherWeight(bot) {
  const role = PROFESSIONS[bot.p.prof]?.role;
  return (G.roleWeight[role] ?? 0) + (G.styleWeight[bot.style] ?? 0);
}
export const gatherRoll = (id) => (Math.abs(Math.imul(Number(id) | 0, 2654435761)) % 1000) / 1000;

/** N6d: does this bot gather when its team is poor? Its own roll, or it is one of the team's BOT_GATHER.minVolunteers likeliest bots. */
export function volunteers(bot) {
  if (gatherRoll(bot.p.id) < gatherWeight(bot)) return true;
  const team = bot.p.team, ranked = [];
  for (const q of bot.m.players.values()) if (q.team === team && q.bot && q.role === 'soldier') ranked.push({ id: q.id, v: gatherWeight(q.bot) - gatherRoll(q.id) });
  ranked.sort((a, b) => b.v - a.v || a.id - b.id);
  return ranked.slice(0, G.minVolunteers).some((r) => r.id === bot.p.id);
}

/** N6d: the escort weight (role + style, BOT_GATHER.camp) and a second fixed roll on the id. */
export function escortWeight(bot) {
  const role = PROFESSIONS[bot.p.prof]?.role;
  return (G.camp.roleWeight[role] ?? 0) + (G.camp.styleWeight[bot.style] ?? 0);
}
export const escortRoll = (id) => ((Math.imul((Number(id) | 0) ^ 0x5bd1e995, 2246822519) >>> 0) % 1000) / 1000;

const jobs = (m, team) => { let n = 0; for (const q of m.players.values()) if (q.team === team && q.bot?.gather && q.bot.gather.phase !== 'escort') n++; return n; };

/** Team bots free to escort `bot` to a camp seam, nearest first. */
function escortsFor(bot) {
  const m = bot.m, p = bot.p, out = [];
  for (const q of m.players.values()) {
    const b = q.bot;
    if (!b || q === p || q.team !== p.team || !q.alive || q.role !== 'soldier' || !q.pos) continue;
    if (b.gather || b.errand || b.build || b.trip || b.guard || b.hunt || b.camp || b.cmd || b.equipAt || b.inFight() || b.threats > 0 || hpShare(q) < G.minHp) continue;
    const d = flat(q.pos, p.pos);
    if (d > G.camp.recruitDist || escortRoll(q.id) >= escortWeight(b)) continue;
    out.push({ b, d });
  }
  return out.sort((a, b) => a.d - b.d || a.b.p.id - b.b.p.id).map((e) => e.b);
}

/** No Brood camp that is alive stands beside this seam (its guards are gone: cleared and not yet regrown). */
const campCleared = (m, s) => !(m.camps?.sites ?? []).some((c) => c.state === 'alive' && flat(c, s) < G.camp.campNear);

function pickSeam(bot, crew) {
  const m = bot.m, p = bot.p, home = m.teams[p.team].stronghold;
  const group = crew.length >= G.camp.minEscorts;
  let best = null, bs = Infinity;
  for (const s of m.gathering.seams) {
    const camp = s.kind === 'camp';
    if (!knows(m, p.team, 'seam', s.id) || s.side !== p.team || !(G.kinds.includes(s.kind) || (camp && group && campCleared(m, s))) || s.stock < E.kinds[s.kind].chunk) continue;
    const drop = m.gathering.nearestDropOff?.(p.team, s.x, s.z);
    if ((drop ? drop.d : flat(s, home)) > (camp ? G.camp.maxDist : G.maxDist)) continue;
    if (bot.enemiesNear(s.x, s.z, G.safe).length) continue;
    const score = flat(s, p.pos) - s.stock * (camp ? G.camp.richness : G.richness);
    if (score < bs) { bs = score; best = s; }
  }
  return best;
}

/** The seam of a gather order: the one at the place the sender gave, else the usual pick, else the nearest own seam with stock. */
function orderedSeam(bot, order) {
  const m = bot.m, p = bot.p;
  const near = (list, at) => list.reduce((a, b) => (!a || flat(b, at) < flat(a, at) ? b : a), null);
  const known = m.gathering.seams.filter((s) => s.stock >= 1 && knows(m, p.team, 'seam', s.id));
  if (order.spot) return near(known, order.spot);
  return pickSeam(bot, []) ?? near(known.filter((s) => s.side === p.team && s.kind !== 'camp'), p.pos);
}

/** At the stronghold a gatherer with credits to spare buys the next ore pack. */
function buyPack(bot) {
  const m = bot.m, p = bot.p, g = m.gathering, next = PACKS[g.packOf(p)];
  if (!next || p.credits < next.cost + Q.packReserve || !m.services?.canUseServices(p)) return;
  if (bot.gatherOrder || volunteers(bot)) g.buyPack(p);
}

/** The point beside the nearest drop-off (stronghold or depot, N6d) on the side the bot comes from, inside its delivery range. */
function homePoint(m, p) {
  const n = m.gathering.nearestDropOff?.(p.team, p.pos.x, p.pos.z);
  const home = n?.s ?? m.teams[p.team].stronghold;
  const dx = p.pos.x - home.x, dz = p.pos.z - home.z, l = Math.hypot(dx, dz) || 1;
  const r = STRUCTURES[home.type].radius + (n?.depot ? DEPOT.deliverRange * 0.5 : G.homeOffset);
  return { x: home.x + dx / l * r, z: home.z + dz / l * r };
}

/** An escort's turn: stay with the gatherer's job, leave when it ends (or the escort is called away). */
function thinkEscort(bot, job) {
  const m = bot.m, lead = m.players.get(job.of), lj = lead?.bot?.gather;
  if (!lead?.alive || !lj || lj.phase !== 'go' || lj.seam !== job.seam || bot.guard || bot.hunt?.party || bot.camp || bot.trip
    || m.time - job.since > G.giveUp) end(bot);
}

function toHome(bot, job) {
  const at = homePoint(bot.m, bot.p);
  job.phase = 'back'; job.x = at.x; job.z = at.z; job.since = bot.m.time;
}
function end(bot) { bot.gather = null; bot.gatherAt = bot.m.time; }

/** On each bot think: start, advance or end a gather job. */
export function thinkGather(bot) {
  const m = bot.m, p = bot.p, g = m.gathering, now = m.time;
  if (!g) { bot.gather = null; return; }
  const home = m.teams[p.team]?.stronghold;
  const job = bot.gather;
  if (!p.alive || !home || home.hp <= 0 || !m.structures.has(home.id)) { bot.gather = null; return; }
  if (job?.phase === 'escort') { thinkEscort(bot, job); return; }
  const carried = g.carryOf(p);
  if (bot.gatherOrder && now >= bot.gatherOrder.until) bot.gatherOrder = null;
  buyPack(bot);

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
    // A seam no drop-off covers: a bot with the credits sets up a depot there first.
    if (flat(p.pos, seam) <= E.gather.range - 0.5 && !m.actions.casting(p) && now >= Q.depotAfter && flat(seam, home) > BOT_ORE.depot.minHomeDist && m.soldierDepot?.why(p) === null && p.credits >= m.soldierDepot.price + Q.depotReserve && m.actions.readyAt(p, DEPOT_ID) <= now) {
      if (!m.actions.use(p, DEPOT_ID)) { bot.roleStats.depots = (bot.roleStats.depots ?? 0) + 1; return; }
    }
    if (seam.stock < 1) { if (carried >= G.minLoad) toHome(bot, job); else end(bot); return; }
    if (flat(p.pos, seam) <= E.gather.range - 0.5 && !m.actions.casting(p) && g.canGather(p) === null && m.actions.readyAt(p, GATHER_ID) <= now) {
      const err = m.actions.use(p, GATHER_ID);
      if (!err) bot.roleStats.gathers = (bot.roleStats.gathers ?? 0) + 1;
    }
    return;
  }

  // Under orders: no waiting, no poor team, no limit on how many.
  const order = bot.gatherOrder;
  if (order) {
    if (bot.inFight() || bot.threats > 0 || hpShare(p) < G.minHp || m.over || m.teams[p.team].ai?.assault?.members.has(p.id) || m.actions?.casting(p)) return;
    if (g.full(p)) { bot.gather = { phase: 'back', seam: null, since: now, ...homePoint(m, p) }; return; }
    const seam = orderedSeam(bot, order);
    if (!seam) return;
    bot.gather = { phase: 'go', seam, since: now, x: seam.x, z: seam.z };
    bot.roleStats.gatherOrders = (bot.roleStats.gatherOrders ?? 0) + 1;
    return;
  }

  // Start a job?
  if (now < G.minTime || now - (bot.gatherAt ?? -1e9) < G.cooldown || now - (bot.gatherCheckAt ?? -1e9) < G.checkEvery) return;
  bot.gatherCheckAt = now;
  if (m.teams[p.team].flux >= G.poorFlux) return;
  if (bot.inFight() || bot.threats > 0 || bot.errand || bot.trip || bot.guard || bot.hunt || bot.camp || bot.equipAt || hpShare(p) < G.minHp) return;
  if (m.over || m.lateGame || bot.cmd || m.teams[p.team].ai?.assault?.members.has(p.id) || !volunteers(bot) || jobs(m, p.team) >= G.maxPerTeam) return;
  if (m.actions?.casting(p)) return;
  if (carried >= 1) { bot.gather = { phase: 'back', seam: null, since: now, ...homePoint(m, p) }; return; } // picked up a drop: deliver it
  const crew = escortsFor(bot);
  const seam = pickSeam(bot, crew);
  if (!seam) return;
  bot.gather = { phase: 'go', seam, since: now, x: seam.x, z: seam.z };
  bot.roleStats.gatherJobs = (bot.roleStats.gatherJobs ?? 0) + 1;
  if (seam.kind !== 'camp') return;
  bot.roleStats.campSeamJobs = (bot.roleStats.campSeamJobs ?? 0) + 1;
  crew.slice(0, G.camp.escorts).forEach((b, i) => { // guard spots around the seam, spread by order
    const a = (b.p.id % 6) * Math.PI / 3 + i;
    b.gather = { phase: 'escort', of: p.id, seam, since: now, x: seam.x + Math.sin(a) * G.camp.guard, z: seam.z + Math.cos(a) * G.camp.guard };
    b.roleStats.escorts = (b.roleStats.escorts ?? 0) + 1;
  });
}

/** The goal the job gives (roleGoal), or null. */
export function gatherGoal(bot) {
  const j = bot.gather;
  if (!j) return null;
  if (j.phase === 'back') return { kind: 'point', x: j.x, z: j.z, trip: true, gather: true };
  if (j.phase === 'escort') return { kind: 'point', x: j.x, z: j.z, gather: true };
  return { kind: 'point', x: j.seam.x, z: j.seam.z, gather: true };
}
