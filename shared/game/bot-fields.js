// Bots and Control Fields (P3.2, minimal): shortly before and during a capture window a share of a team's idle bots walks to
// the field and holds its zone, each on its own spot so they spread out instead of clumping (DESIGN §8.2). The send is
// recomputed once a second per team (fieldPlan): every candidate window gets a quota, the nearest eligible bots (distance over
// the role's weight, bots already sent keep a head start) fill it, and a bot answers only one window. Bots hunting, in a camp
// party, guarding, home on a services trip, defending the base by role, hurt, or following a command are left alone
// (Bot.goal asks after those). The AI commander's planning (P3.6, commander-fields.js) grows the share of the window it chose (all of
// commitShare once its wave is committed and the window open) and sends a field guard to a held field under attack, whose members hold
// that zone first. Numbers: bots-roles-data.js FIELD_AI, fields-data.js FIELD_PLAN.

import { FIELD_AI as A } from './bots-roles-data.js';
import { roleOf } from './bot-roles.js';
import { FIELD_PLAN as FP } from './fields-data.js';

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
  if (bot.m?.teams?.[p.team]?.ai?.homeAlarm) return false;                                  // M.4: the base needs it
  if (bot.m?.teams?.[p.team]?.ai?.assault?.members.has(p.id)) return false;                 // M.4: on the assault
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
 * Pure given its inputs (tests call it directly). prev = the last plan, for the head start. boost = { n, share } | null: the AI
 * commander's chosen window (P3.6, commander-fields.js) asks for `share` more of the team.
 */
export function planFields(members, views, now, prev = null, boost = null) {
  const wins = answerable(views, now);
  const out = new Map();
  if (!wins.length || !members.length) return out;
  const total = members.length;
  const share = (v) => stanceShare(v, members[0].p.team) / wins.length + (boost?.n === v.n ? boost.share : 0); // P3.6: the AI commander's chosen window
  const quota = new Map(wins.map((v) => [v.n, Math.min(total, Math.max(A.minSend, Math.round(Math.min(1, share(v)) * total)))]));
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

/**
 * Bot.goal hook (via match.fields.botGoal): the goal point of the window this bot answers, or null. getViews() = the field views with a
 * window; live = some field has one. A bot in the AI commander's field guard (P3.6, ai.fieldGuard) holds that field's zone first.
 */
export function fieldBotGoal(match, bot, getViews, live = true) {
  const now = match.time, team = bot.p.team, T = match.teams[team];
  const ai = T.commander === null ? T.ai : null;
  const g = ai?.fieldGuard;
  if (g && g.members.has(bot.p.id) && fieldFree(bot)) {
    const v = match.fields.get(g.n), s = holdSpot(v, bot.p.id);
    return { kind: 'point', x: s.x, z: s.z, field: g.n, hold: true, fieldGuard: true };
  }
  if (!live) return null;
  let st = plans.get(match);
  if (!st) plans.set(match, (st = [{ at: -1e9, map: new Map(), seen: new Set(), views: [] }, { at: -1e9, map: new Map(), seen: new Set(), views: [] }]));
  const plan = st[team];
  if (now - plan.at >= 1) {
    const views = getViews();
    const members = [];
    for (const q of match.players.values()) if (q.bot && q.team === team && !g?.members.has(q.id)) members.push(q.bot);
    const op = ai?.fieldOp;
    const open = op && views.find((v) => v.n === op.n && v.win && v.win.state !== 'announced');
    const boost = op?.commit && open ? { n: op.n, share: FP.commitShare } : op && op.score >= FP.boostMin ? { n: op.n, share: FP.boost } : null;
    const map = planFields(members, views, now, plan.map, boost);
    const stats = match.fields.stats;
    for (const [id, n] of map) {
      const key = `${id}:${n}:${views.find((v) => v.n === n)?.win?.seq}`;
      if (!plan.seen.has(key)) { plan.seen.add(key); (stats.botSent ??= [0, 0])[team]++; }
    }
    // Healing and back: a bot that dropped out of a window hurt or for a services trip and answers the same window again.
    const heal = (stats.botHealed ??= { left: [0, 0], back: [0, 0] });
    plan.healing ??= new Map();
    for (const [id, n] of plan.map) {
      const b = match.players.get(id)?.bot;
      if (!map.has(id) && b?.p.alive && (b.trip || b.p.hp < b.p.maxHp * A.hpMin)) { plan.healing.set(id, n); heal.left[team]++; }
    }
    for (const [id, n] of plan.healing) {
      if (map.get(id) === n) { heal.back[team]++; plan.healing.delete(id); } else if (!views.some((v) => v.n === n)) plan.healing.delete(id);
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
