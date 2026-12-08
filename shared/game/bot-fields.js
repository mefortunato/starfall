// Bots and Control Fields (P3.2, minimal): shortly before and during a capture window a share of a team's idle bots walks to
// the field and holds its zone, each on its own spot so they spread out instead of clumping (DESIGN §8.2). The send is
// recomputed once a second per team (fieldPlan): every candidate window gets a quota, the nearest eligible bots (distance over
// the role's weight, bots already sent keep a head start) fill it, and a bot answers only one window. Bots hunting, in a camp
// party, guarding, home on a services trip, defending the base by role, hurt, or following a command are left alone
// (Bot.goal asks after those). The AI commander's planning around windows is P3.6. Numbers: bots-roles-data.js FIELD_AI.

import { FIELD_AI as A } from './bots-roles-data.js';
import { roleOf } from './bot-roles.js';

const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const GOLDEN = 2.399963229728653;   // rad: successive ids land on spread-out angles
const plans = new WeakMap();        // match → [per-team plan]

/** A bot's holding spot in a field's zone: spread over the zone by its id, never on the line. */
export function holdSpot(field, id) {
  const hi = Math.min(A.slotRadius[1], field.radius - A.stayBack), lo = Math.min(A.slotRadius[0], hi);
  const a = id * GOLDEN, r = lo + (hi - lo) * ((id * 0.6180339887) % 1);
  return { x: field.x + Math.cos(a) * r, z: field.z + Math.sin(a) * r };
}

/** Is this bot free to answer a window (not on another errand, healthy, not a base defender)? */
export function fieldFree(bot) {
  const p = bot.p;
  if (!p.alive || !p.pos || p.role !== 'soldier') return false;
  if (bot.role === 'defend' || bot.trip || bot.hunt || bot.camp || bot.guard || bot.cmd) return false;
  return p.maxHp <= 0 || p.hp / p.maxHp >= A.hpMin;
}

/** The windows a team can answer now: announced within joinBefore s of opening, or open. */
export function answerable(views, now) {
  return views.filter((v) => v.win && (v.win.state !== 'announced' || v.win.openAt - now <= A.joinBefore));
}

/** Share of a team's bots a window of this field asks for (the holder's own defence is smaller). */
export const stanceShare = (v, team) => (v.owner === team ? A.share.defend : A.share.attack);

/**
 * Who answers which window for a team: Map bot id → field number. members = the team's bots; views = field views.
 * Pure given its inputs (tests call it directly). prev = the last plan, for the head start.
 */
export function planFields(members, views, now, prev = null) {
  const wins = answerable(views, now);
  const out = new Map();
  if (!wins.length || !members.length) return out;
  const total = members.length;
  const quota = new Map(wins.map((v) => [v.n, Math.min(total, Math.max(A.minSend, Math.round(stanceShare(v, members[0].p.team) * total / wins.length)))]));
  const pairs = [];
  for (const b of members) {
    if (!fieldFree(b)) continue;
    const w = A.roleWeight[roleOf(b.p)] ?? 1;
    for (const v of wins) {
      const d = flat(b.p.pos, v);
      if (d > A.maxDist) continue;
      pairs.push({ id: b.p.id, n: v.n, key: d / w * (prev?.get(b.p.id) === v.n ? 0.6 : 1) });
    }
  }
  pairs.sort((x, y) => x.key - y.key || x.id - y.id || x.n - y.n);
  const left = new Map(quota);
  for (const pr of pairs) {
    if (out.has(pr.id) || left.get(pr.n) <= 0) continue;
    out.set(pr.id, pr.n);
    left.set(pr.n, left.get(pr.n) - 1);
  }
  return out;
}

/** Bot.goal hook (via match.fields.botGoal): the goal point of the window this bot answers, or null. getViews() = the field views with a window. */
export function fieldBotGoal(match, bot, getViews) {
  const now = match.time, team = bot.p.team;
  let st = plans.get(match);
  if (!st) plans.set(match, (st = [{ at: -1e9, map: new Map(), seen: new Set(), views: [] }, { at: -1e9, map: new Map(), seen: new Set(), views: [] }]));
  const plan = st[team];
  if (now - plan.at >= 1) {
    const views = getViews();
    const members = [];
    for (const q of match.players.values()) if (q.bot && q.team === team) members.push(q.bot);
    const map = planFields(members, views, now, plan.map);
    const stats = match.fields.stats;
    for (const [id, n] of map) {
      const key = `${id}:${n}:${views.find((v) => v.n === n)?.win?.seq}`;
      if (!plan.seen.has(key)) { plan.seen.add(key); (stats.botSent ??= [0, 0])[team]++; }
    }
    plan.at = now; plan.map = map; plan.views = views;
  }
  const n = plan.map.get(bot.p.id);
  if (n === undefined || !fieldFree(bot)) return null;
  const v = plan.views.find((x) => x.n === n);
  if (!v) return null;
  const s = holdSpot(v, bot.p.id);
  return { kind: 'point', x: s.x, z: s.z, field: n, hold: true };
}
