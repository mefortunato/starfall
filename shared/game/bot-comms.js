// The bot half of team communication (N.10b, DESIGN §17.10): chat line templates, team-relative place words, how a bot
// answers a command (obey or decline, and why), what an accepted command does to it, and the goal it gives (read by
// bots.js goal()). Numbers and wording: comms-lines-data.js; the obedience chance: commands.js. The system that drives it
// each tick is systems/bot-comms.js. No Math.random: callers pass the comms rng.

import { LINES, PLACES, BOT_COMMS as BCM } from './comms-lines-data.js';
import { obedienceChance } from './commands.js';
import { startParty, endParty, partyOf } from './bot-camps.js';

const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const hpShare = (o) => (o && o.maxHp > 0 ? o.hp / o.maxHp : 1);

/** Fills `{key}` placeholders from vars (a missing key becomes an empty string; doubled spaces are closed up). */
export function fillLine(tpl, vars = {}) {
  return tpl.replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? '')).replace(/\s{2,}/g, ' ').trim();
}

/** One variant of LINES[key] (or of a list), filled, chosen by rng. */
export function pickLine(rng, key, vars) {
  const list = Array.isArray(key) ? key : LINES[key];
  if (!list?.length) return '';
  return fillLine(list[Math.floor(rng() * list.length) % list.length], vars);
}

/** Team-relative words for a place: "near our base", "mid left", "on their side right"... */
export function placeWords(m, team, x, z) {
  const own = m.map.bases[team], their = m.map.bases[1 - team], W = PLACES.words;
  if (!own || !their) return '';
  if (Math.hypot(x - own.x, z - own.z) < PLACES.near) return W.ownBase;
  if (Math.hypot(x - their.x, z - their.z) < PLACES.near) return W.theirBase;
  const ax = their.x - own.x, az = their.z - own.z, L = Math.hypot(ax, az) || 1;
  const t = ((x - own.x) * ax + (z - own.z) * az) / (L * L);
  const lat = ((x - own.x) * az - (z - own.z) * ax) / L; // > 0: right of the line, looking from our base
  const band = t < PLACES.ownBelow ? W.own : t > PLACES.theirAbove ? W.their : W.mid;
  const side = Math.abs(lat) < PLACES.flank ? '' : lat > 0 ? W.right : W.left;
  return side ? `${band} ${side}` : band;
}

/** Is the bot mid-fight (engaged with something that fights back, or hurt lately)? */
export function midFight(bot) {
  return bot.inFight() || (!!bot.hurtBy && bot.m.time - bot.hurtBy.at < BCM.midFightHurt);
}

/** The obedience context of a bot for command record rec (from a sender of role rec.role). */
export function obeyContext(bot, rec) {
  const m = bot.m, ai = m.teams[bot.p.team].ai;
  return {
    role: rec.role, k: rec.k, hpFrac: hpShare(bot.p), midFight: midFight(bot), campLocked: !!bot.camp,
    inAiSquad: rec.role === 'ai' || !!ai?.party?.members.has(bot.p.id),
  };
}

/** Why a bot would decline: 'hurt' | 'fight' | 'camp' | 'other' (the decline line table). */
export function declineReason(ctx, hurtBelow) {
  if (ctx.hpFrac < hurtBelow) return 'hurt';
  if (ctx.midFight) return 'fight';
  if (ctx.campLocked) return 'camp';
  return 'other';
}

/**
 * A bot's answer to command rec: { obey, chance, reason }. `bonus` is added to the chance (a heard call nearby).
 * rng: the comms rng (seeded).
 */
export function answer(bot, rec, rng, bonus = 0, hurtBelow = 0.3) {
  const ctx = obeyContext(bot, rec);
  const chance = Math.min(1, obedienceChance(ctx) + bonus);
  const obey = rng() < chance;
  return { obey, chance, reason: obey ? null : declineReason(ctx, hurtBelow) };
}

/** Takes the bot off its camp party, nest hunt, hunting party and raid defence (an accepted command comes first). */
export function freeBot(bot) {
  const m = bot.m, p = bot.p, ai = m.teams[p.team].ai;
  if (bot.camp) { bot.camp.members.delete(p.id); bot.camp = null; bot.campPlan = null; }
  ai?.party?.members.delete(p.id);
  ai?.defence?.members.delete(p.id);
  bot.hunt = null;
  bot.guard = null;
  bot.gather = bot.gatherOrder = null; // a gather order ends with the next command
}

/** The live Brood camp nearest (x, z) within `r` m, or null. */
function campAt(m, x, z, r = 30) {
  let best = null, bd = r;
  for (const c of m.camps?.list() ?? []) {
    if (c.state !== 'alive') continue;
    const d = Math.hypot(c.x - x, c.z - z);
    if (d < bd) { bd = d; best = c; }
  }
  return best;
}

/** The live nest nearest (x, z) within `r` m, as { id, kind, x, z }, or null. */
function nestAt(m, x, z, r = 30) {
  let best = null, bd = r;
  for (const n of m.aliens?.nests?.() ?? []) {
    const site = m.map.nests?.find((s) => s.id === n.id);
    if (!n.alive || !site) continue;
    const d = Math.hypot(site.x - x, site.z - z);
    if (d < bd) { bd = d; best = { id: n.id, kind: n.kind, x: site.x, z: site.z }; }
  }
  return best;
}

/**
 * What an accepted command does to a bot. clearcamp: it joins (or starts) its team's camp party on the camp at x, z;
 * clearnest: it hunts the nest at x, z (the Lure hunt of bot-camps.js); focus: nothing here (the focus mark it places steers bots, N.10d); anything else steers
 * it (bot.cmd, read by cmdGoal) for BOT_COMMS.hold[k] seconds at most. Returns false when there is nothing to do.
 */
export function applyCommand(bot, rec, scope) {
  const m = bot.m, p = bot.p, now = m.time, k = rec.k;
  if (k === 'clearcamp') {
    const camp = campAt(m, rec.x, rec.z);
    if (!camp) return false;
    let P = partyOf(m, p.team);
    if (P?.members.has(p.id) && P.camp === camp.id) return true;
    freeBot(bot);
    bot.cmd = null;
    if (P && P.camp !== camp.id) { endParty(m, p.team, 'command'); P = null; }
    if (P) { P.members.add(p.id); bot.camp = P; } else startParty(m, p.team, camp, [p.id], 'cmd');
    return true;
  }
  if (k === 'clearnest') {
    const n = nestAt(m, rec.x, rec.z);
    if (!n) return false;
    if (bot.hunt?.nest === n.id) return true;
    freeBot(bot);
    bot.cmd = null;
    bot.hunt = { nest: n.id, kind: n.kind, x: n.x, z: n.z, party: false };
    bot.huntT = 0;
    return true;
  }
  if (k === 'gather') { // bot-gather.js works it, trip after trip, until the time is up
    freeBot(bot);
    bot.cmd = null;
    bot.build = bot.trip = null;
    bot.gatherOrder = { until: now + BCM.hold.gather, from: rec.by, spot: rec.spot ? { x: rec.x, z: rec.z } : null };
    return true;
  }
  if (k === 'focus') return true; // the mark itself steers bots (systems/focus-mark.js prefer, N.10d)
  freeBot(bot);
  const hold = BCM.hold[k] ?? 30;
  bot.cmd = { k, x: rec.x, z: rec.z, id: rec.id, from: rec.by, scope, rec, since: now, until: Math.min(rec.until, now + hold), arrivedAt: null };
  return true;
}

/** The point a target id stands at for an attack command: an enemy structure, else a soldier or entity, else null. */
function attackPoint(m, team, id, idk) {
  const s = idk === 'player' || idk === 'entity' ? null : m.structures.get(id);
  if (s && s.team !== team && s.hp > 0) return { kind: 'structure', id: s.id, x: s.x, z: s.z };
  const q = idk === 'structure' ? null : idk === 'entity' ? m.entities.get(id) : idk === 'player' ? m.players.get(id) : m.players.get(id) ?? m.entities.get(id);
  if (q && q.alive !== false && q.pos && (!m.vision || m.vision.canSee(team, q))) return { kind: 'point', x: q.pos.x, z: q.pos.z }; // B.3: not an unseen enemy
  return null;
}

/**
 * The goal an accepted command gives (bots.js goal() asks first), or null. Ends the command when its time is up, a rally
 * or retreat point was reached (a rally after BOT_COMMS.doneAfterArrive s), or the one to follow or help is gone.
 */
export function cmdGoal(bot) {
  const c = bot.cmd;
  if (!c) return null;
  const m = bot.m, p = bot.p, now = m.time;
  if (now > c.until) { bot.cmd = null; return null; }
  let g = null;
  if (c.k === 'attack') g = c.id !== null && c.id !== undefined ? attackPoint(m, p.team, c.id, c.rec?.idk) : null;
  if (!g && (c.k === 'attack' || c.k === 'defend' || c.k === 'rally' || c.k === 'hold')) g = Number.isFinite(c.x) ? { kind: 'point', x: c.x, z: c.z } : null;
  if (c.k === 'retreat') { const h = m.teams[p.team].stronghold; g = h ? { kind: 'point', x: h.x, z: h.z } : null; }
  if (c.k === 'follow' || c.k === 'need') {
    const q = m.players.get(c.k === 'follow' && c.id !== null && c.id !== undefined ? c.id : c.from);
    if (!q?.alive || q.team !== p.team) { bot.cmd = null; return null; }
    if (c.k === 'need' && hpShare(q) >= 0.95 && flat(q.pos, p.pos) < BCM.arrive) { bot.cmd = null; return null; }
    g = { kind: 'point', x: q.pos.x, z: q.pos.z };
  }
  if (!g) { bot.cmd = null; return null; }
  if (flat(g, p.pos) < BCM.arrive) {
    c.arrivedAt ??= now;
    if (c.k === 'retreat' || (c.k === 'rally' && now - c.arrivedAt > BCM.doneAfterArrive)) { bot.cmd = null; return null; }
  }
  return { ...g, cmd: c.k };
}
