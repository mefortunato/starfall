// Bot jobs that a single soldier sneaks off to do: carry a lodestone to the enemy, or one away from home (DESIGN §17.26), tap an enemy relay
// or cut a tap out of an own one (§17.28), fetch a brood gland, smear it on an enemy building or scrub one off (§17.30). Decided on the bot's think cadence (bots.js); the movement reads errandGoal through roleGoal.
// bot.errand = { k: 'fetch' | 'carry' | 'rescue' | 'away' | 'tap' | 'cut' | 'gland' | 'smear' | 'scrub', since, x, z, stone?, gland?, sid?, tid? }. One bot of a team carries, one taps; two rescue.
// A bot knows only what its team sees or remembers (ai-vision.js), plus what everyone is shown: stones on the ground, and carriers while a star is coming.

import { STRUCTURES } from './data.js';
import { intelOf } from './ai-vision.js';
import { LODE_TAKE, LODE_THROW, LODESTONE, BOT_LODE as BL } from './lodestone-data.js';
import { SCENT, SCENT_TAKE, SCENT_SMEAR, SCENT_SCRUB, BOT_SCENT as BS } from './scent-data.js';
import { TAP_PLANT, TAP_PULL, WIRETAP, BOT_TAP as BT } from './wiretap-data.js';

const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const toward = (from, to, d) => { const l = flat(from, to) || 1; return { x: from.x + (to.x - from.x) / l * d, z: from.z + (to.z - from.z) / l * d }; };
const hpShare = (p) => p.hp / p.maxHp;
const GIVE_UP = 150; // s

const crew = (m, team, kinds) => { const out = []; for (const q of m.players.values()) if (q.team === team && q.alive && q.bot?.errand && kinds.includes(q.bot.errand.k)) out.push(q); return out; };
/** Nothing else wants this bot. */
const free = (bot) => !bot.trip && !bot.guard && !bot.hunt && !bot.camp && !bot.cmd && !bot.gather && !bot.build && !bot.equipAt && !bot.inFight() && !bot.threats
  && !bot.m.teams[bot.p.team].ai?.assault?.members.has(bot.p.id);
/** Nothing that cannot wait keeps this bot: a relay to tap comes before a camp, a hunt, ore or a building site. */
const spare = (bot) => !bot.trip && !bot.guard && !bot.cmd && !bot.equipAt && !bot.hunt?.party && !bot.inFight() && !bot.threats
  && !bot.m.teams[bot.p.team].ai?.assault?.members.has(bot.p.id);
/** The quick unit does these jobs best; the nearest of the free soldiers goes. */
function likeliest(bot, at, max, can = free) {
  let best = null, bs = Infinity;
  for (const q of bot.m.players.values()) {
    if (q.team !== bot.p.team || !q.alive || !q.bot || q.role !== 'soldier' || q.bot.errand || !can(q.bot)) continue;
    const d = flat(q.pos, at);
    if (d > max) continue;
    const s = d + ((q.unit ?? 1) - 1) * 40;
    if (s < bs) { bs = s; best = q; }
  }
  return best === bot.p;
}

const start = (bot, k, at, extra) => {
  bot.hunt = bot.camp = bot.gather = bot.build = null;
  bot.errand = { k, since: bot.m.time, x: at.x, z: at.z, ...extra };
  const rs = bot.roleStats;
  (rs.errands ??= {})[k] = (rs.errands[k] ?? 0) + 1;
};
const act = (bot, id) => { const m = bot.m, p = bot.p; return !m.actions.casting(p) && m.actions.readyAt(p, id) <= m.time ? m.actions.use(p, id) : 'busy'; };

/** Where a stone should go: the enemy building nearest the bot that the team remembers, else where the enemy base must be. */
function victim(bot) {
  const intel = intelOf(bot.m, bot.p.team), from = bot.p.pos;
  const s = intel.structures().filter((q) => q.type !== 'wall')
    .sort((a, b) => flat(a, from) - flat(b, from))[0];
  return s ?? intel.enemyBase();
}

function carry(bot, stone) {
  const m = bot.m, p = bot.p, j = bot.errand, next = m.starfall.next, left = next ? next.at - m.time : Infinity;
  const own = [...m.structures.values()].filter((s) => s.team === p.team), nearOwn = own.sort((a, b) => flat(a, p.pos) - flat(b, p.pos))[0];
  // A star is coming and this stone lies at home: out with it.
  if (next && nearOwn && flat(nearOwn, p.pos) < BL.away && (j.k === 'away' || m.lodestone.catching(stone) >= 0)) {
    const foe = intelOf(m, p.team).farBase(), out = toward(nearOwn, foe, BL.away + STRUCTURES[nearOwn.type].radius);
    j.k = 'away'; j.x = out.x; j.z = out.z;
    if (left <= LODESTONE.lock + 0.6) { p.yaw = Math.atan2(-(foe.x - p.pos.x), -(foe.z - p.pos.z)); act(bot, LODE_THROW); }
    return;
  }
  const to = victim(bot);
  if (!to) { const h = intelOf(m, p.team).farBase(); j.x = h.x; j.z = h.z; return; }
  j.k = 'carry';
  const d = flat(to, p.pos) - STRUCTURES[to.type ?? 'stronghold'].radius;
  if (next && (d <= BL.at || left <= BL.throwLeft || (hpShare(p) < BL.hurt && bot.threats > 0))) {
    if (d <= BL.at && left > BL.throwLeft && hpShare(p) >= BL.hurt) { j.x = p.pos.x; j.z = p.pos.z; return; } // there already: hold on to it as long as that is safe
    p.yaw = Math.atan2(-(to.x - p.pos.x), -(to.z - p.pos.z));
    act(bot, LODE_THROW);
    return;
  }
  if (next) { j.x = to.x; j.z = to.z; return; }
  const wait = d > BL.hold ? toward(to, p.pos, BL.hold) : p.pos; // wait out of sight until the star is announced
  j.x = wait.x; j.z = wait.z;
}

function stoneJobs(bot) {
  const m = bot.m, p = bot.p, L = m.lodestone, sf = m.starfall;
  if (!L || !sf?.on || m.lateGame || hpShare(p) < BL.minHp) return false; // the Hive has surged: everything goes at the strongholds
  const next = sf.next;
  if (next) { // a stone lies by an own building while a star is coming
    for (const s of L.stones()) {
      if (s.held || !s.live || L.catching(s) < 0) continue;
      if (![...m.structures.values()].some((q) => q.team === p.team && flat(q, s) < BL.rescue) || flat(p.pos, s) > BL.rescueDist) continue;
      if (crew(m, p.team, ['rescue', 'away']).length >= BL.rescuers) continue;
      start(bot, 'rescue', s, { stone: s });
      return true;
    }
  }
  if (sf.nextAt - m.time > BL.lead || (next && next.at - m.time < 15) || crew(m, p.team, ['fetch', 'carry']).length) return false;
  if ([...m.players.values()].some((q) => q.team === p.team && L.carrying(q))) return false; // somebody has one
  const s = L.stones().filter((q) => !q.held && !bot.enemiesNear(q.x, q.z, 30).length).sort((a, b) => flat(a, p.pos) - flat(b, p.pos))[0];
  if (!s || !likeliest(bot, s, BL.maxDist)) return false;
  start(bot, 'fetch', s, { stone: s });
  return true;
}

function tapJobs(bot) {
  const m = bot.m, p = bot.p, W = m.wiretap, T = m.teams[p.team];
  if (!W || hpShare(p) < BT.minHp) return false;
  for (const t of W.taps()) { // a tap the team has found and does not want to keep
    if (t.team === p.team || !t.known || t.leave || W.lying(p.team)) continue;
    if (T.commander !== null && m.time - t.foundAt < BT.wait) continue; // a person commands: theirs to use first
    const s = m.structures.get(t.sid);
    if (!s || crew(m, p.team, ['cut']).length || !likeliest(bot, s, BT.cutDist, spare)) continue;
    start(bot, 'cut', s, { sid: s.id });
    return true;
  }
  if (m.time < BT.after || m.lateGame || m.time < (T.tapTryAt ?? 0) || crew(m, p.team, ['tap']).length) return false;
  if (W.taps().filter((t) => t.team === p.team).length >= WIRETAP.max) return false;
  const known = intelOf(m, p.team).structures(), guns = known.filter((s) => STRUCTURES[s.type].turret);
  const s = known.filter((q) => q.type === WIRETAP.type && !W.on(q.id) && !guns.some((g) => flat(g, q) < BT.guns)).sort((a, b) => flat(a, p.pos) - flat(b, p.pos))[0];
  if (!s || !likeliest(bot, s, BT.maxDist, spare)) return false;
  T.tapTryAt = m.time + BT.every;
  start(bot, 'tap', s, { sid: s.id });
  return true;
}

// ---------------------------------------------------------------- the brood's scent (§17.30)

/** Free enough for it: even somebody of an assault may leave for this, late in the match everybody is in one. */
const loose = (bot) => !bot.trip && !bot.guard && !bot.cmd && !bot.equipAt && !bot.inFight() && !bot.threats;
/** The enemy building a carrier makes for: near, and rather one without turrets about it. */
function smearAt(bot) {
  const known = intelOf(bot.m, bot.p.team).structures().filter((s) => s.type !== 'wall'), guns = known.filter((s) => STRUCTURES[s.type].turret);
  const cost = (s) => flat(s, bot.p.pos) + (guns.some((g) => flat(g, s) < BS.guns) ? BS.gunPenalty : 0);
  return known.sort((a, b) => cost(a) - cost(b))[0] ?? null;
}
function leaveAssault(bot) { bot.m.teams[bot.p.team].ai?.assault?.members.delete(bot.p.id); }
function scentJobs(bot) {
  const m = bot.m, p = bot.p, C = m.scent;
  if (!C || hpShare(p) < BS.minHp) return false;
  for (const k of C.marks()) { // one the team has noticed on a building of its own
    if (k.by === p.team || !k.known) continue;
    const s = m.structures.get(k.sid);
    if (!s || crew(m, p.team, ['scrub']).length || !likeliest(bot, s, BS.scrubDist, loose)) continue;
    leaveAssault(bot);
    start(bot, 'scrub', s, { sid: s.id });
    return true;
  }
  if (crew(m, p.team, ['gland', 'smear']).length || C.marks().some((k) => k.by === p.team)) return false;
  const g = C.glands().filter((q) => !q.held && !bot.enemiesNear(q.x, q.z, 30).length).sort((a, b) => flat(a, p.pos) - flat(b, p.pos))[0];
  if (!g || !likeliest(bot, g, BS.maxDist, loose)) return false;
  leaveAssault(bot);
  start(bot, 'gland', g, { gland: g });
  return true;
}
/** With a gland in hand: to the building, and smear it. */
function carryGland(bot) {
  const m = bot.m, p = bot.p, j = bot.errand;
  const here = m.scent.smearable(p);
  if (here) { j.x = p.pos.x; j.z = p.pos.z; j.sid = undefined; act(bot, SCENT_SMEAR); return; }
  const s = smearAt(bot);
  j.k = 'smear'; j.sid = s?.id;
  const to = s ?? intelOf(m, p.team).farBase();
  j.x = to.x; j.z = to.z;
}

/** On each bot think: start, advance or end a job. */
export function thinkErrand(bot) {
  const m = bot.m, p = bot.p;
  if (!m.lodestone && !m.wiretap && !m.scent) return;
  if (!p.alive || m.over) { bot.errand = null; return; }
  const held = m.lodestone?.carrying(p) ?? null;
  if (held) { bot.errand ??= { k: 'carry', since: m.time, x: p.pos.x, z: p.pos.z }; carry(bot, held); return; }
  if (m.scent?.carrying(p)) { if (!bot.errand) start(bot, 'smear', p.pos); carryGland(bot); return; }
  const j = bot.errand;
  if (!j && loose(bot) && !m.actions?.casting(p) && scentJobs(bot)) return;
  if (!j) { if (spare(bot) && !m.actions?.casting(p)) { if (!(free(bot) && stoneJobs(bot))) tapJobs(bot); } return; }
  if (j.k === 'smear' || j.k === 'carry' || j.k === 'away' || m.time - j.since > GIVE_UP || bot.cmd || bot.trip) { bot.errand = null; return; } // thrown, lost or called away
  if (j.k === 'fetch' || j.k === 'rescue') {
    const s = j.stone;
    if (s.held || !m.lodestone.stones().includes(s) || (j.k === 'fetch' && bot.threats > 2)) { bot.errand = null; return; }
    j.x = s.x; j.z = s.z;
    if (flat(p.pos, s) <= LODESTONE.take.range - 0.4) act(bot, LODE_TAKE);
    return;
  }
  if (j.k === 'gland') {
    const g = j.gland;
    if (g.held || !m.scent.glands().includes(g) || bot.threats > BS.threats) { bot.errand = null; return; }
    if (flat(p.pos, g) <= SCENT.take.range - 0.4) act(bot, SCENT_TAKE);
    return;
  }
  if (j.k === 'scrub') {
    const s = m.structures.get(j.sid);
    if (!s || !m.scent.marks().some((k) => k.sid === j.sid && k.by !== p.team) || hpShare(p) < BS.quitHp) { bot.errand = null; return; }
    if (flat(p.pos, s) - STRUCTURES[s.type].radius <= SCENT.scrub.range - 0.4) act(bot, SCENT_SCRUB);
    return;
  }
  const s = m.structures.get(j.sid), done = j.k === 'tap' ? m.wiretap.on(j.sid) : !m.wiretap.on(j.sid);
  if (!s || done || bot.threats > BT.threats || hpShare(p) < BT.quitHp) { bot.errand = null; return; }
  if (flat(p.pos, s) - STRUCTURES[s.type].radius <= WIRETAP.range - 0.4) act(bot, j.k === 'tap' ? TAP_PLANT : TAP_PULL);
}

/** The goal the job gives (roleGoal), or null. */
export function errandGoal(bot) {
  const j = bot.errand;
  if (!j) return null;
  const s = j.sid !== undefined ? bot.m.structures.get(j.sid) : null;
  if (!s) return { kind: 'point', x: j.x, z: j.z, errand: true };
  const at = toward(s, bot.p.pos, STRUCTURES[s.type].radius + 1.6); // beside it, on the bot's side
  return { kind: 'point', ...at, errand: true };
}
