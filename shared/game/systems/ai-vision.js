// The AI under the fog of war (B.3, DESIGN §17.13): keeps each team's memory fresh (ai-vision.js TeamIntel, read by the
// AI commander and the bots instead of the full state), plays the Scout Beacon for bots (buying at spawn up to a team
// cap, choosing and walking to a scored spot near a purpose point, planting; hunting enemy beacons the team has found)
// and gives the AI commander its flank scouts (one bot per flank carries beacons there). The commander's own scouting
// trips live in commander.js (ai.scoutTrip); the bots go where goal() tells them (bots.js asks match.aiVision.goal).
// Numbers: ../ai-vision-data.js. Deterministic: each bot samples spots with its own mulberry32 from the match seed.
//
// API: match.aiVision = { intel(team), goal(bot) → nav goal | null, botState(p), planted(p, beacon), stats }.

import { AI_VISION as AV } from '../ai-vision-data.js';
import { intelOf, purposes, covered, bestSpot, quality, botBuyCount, laneOf, lanePoint } from '../ai-vision.js';
import { SCOUT } from '../vision-data.js';
import { mulberry32 } from '../../terrain.js';

const B = AV.bot, C = AV.commander;
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export default function aiVision(match) {
  const stats = {
    memory: { hits: 0, picks: 0 }, scouting: { trips: 0, seen: 0, failed: 0 }, flankScouts: 0,
    plans: 0, abandoned: { time: 0, refused: 0, broken: 0 }, why: {}, placed: { good: 0, fair: 0, poor: 0 }, bought: 0, huntTrips: 0,
  };
  const st = new WeakMap(); // bot player → { at, plan, walk, hunt, duty, rng }
  const stateOf = (p) => {
    let s = st.get(p);
    if (!s) { s = { at: 0, plan: null, walk: null, hunt: null, duty: null, rng: mulberry32(((match.seed ?? 1) * 7919 + p.id * 104729 + 17) >>> 0) }; st.set(p, s); }
    return s;
  };
  let memAcc = 0, scoutAcc = 0;

  /** Where p's flank scout duty sends it: the flank's purpose point. */
  const flankPoint = (team, side) => lanePoint(laneOf(match, team), C.flankAt, side * C.flankSide);

  function huntPick(p, s) {
    if (p.bot.threats) { s.hunt = null; return; }
    let best = null, bd = B.hunt.detour;
    const intel = intelOf(match, p.team);
    for (const e of intel.beacons()) {
      if (intel.conf(e, 'beacon') < B.hunt.conf) continue;
      const d = flat(e, p.pos);
      if (d < bd) { bd = d; best = e; }
    }
    if (best && s.hunt?.id !== best.id) stats.huntTrips++;
    s.hunt = best ? { id: best.id, x: best.x, z: best.z } : null;
  }

  function think(p) {
    const V = match.vision, s = stateOf(p), now = match.time, bot = p.bot;
    if (s.plan?.hold) { if (now < s.plan.hold) return; s.plan = null; stats.abandoned.broken++; }
    if (now < s.at) return;
    s.at = now + B.think;
    huntPick(p, s);
    if (V.n(p) <= 0) { s.plan = null; s.walk = null; return; }
    if (s.plan && now > s.plan.until) { s.plan = null; stats.abandoned.time++; }
    if (match.actions?.casting(p)) return;
    if (s.plan) {
      if (bot.inFight()) return;
      if (flat(s.plan, p.pos) > B.reach) return;
      const r = V.place(p); // at its feet, at most `reach` m from the scored spot (no range refusal if it drifts a little)
      if (r == null) s.plan.hold = now + SCOUT.channel + 0.5;
      else { s.plan = null; stats.abandoned.refused++; stats.why[r] = (stats.why[r] ?? 0) + 1; }
      return;
    }
    s.walk = null;
    if (bot.inFight() || bot.threats) return;
    const own = V.beacons(p.team);
    s.skip ??= new Map();
    const open = purposes(match, p.team).filter((q) => !covered(own, q.x, q.z) && !((s.skip.get(`${q.kind}${Math.round(q.x)}`) ?? -1) > now));
    // The nearest open purpose point in its zone; a flank scout keeps its last charge for its flank.
    const flank = s.duty ? open.find((q) => q.kind === s.duty.side) ?? null : null;
    let target = null, bd = B.zone;
    if (!flank || V.n(p) > 1) for (const q of open) { const d = flat(q, p.pos); if (d < bd) { bd = d; target = q; } }
    target ??= flank;
    if (!target) return;
    if (flat(target, p.pos) > B.zone) { s.walk = { x: target.x, z: target.z }; return; } // a flank scout on its way
    const spot = bestSpot(match, p, target, s.rng, (x, z) => V.plantError(p, x, z));
    if (!spot || flat(spot, p.pos) > B.detour) { s.skip.set(`${target.kind}${Math.round(target.x)}`, now + B.retry); return; }
    s.plan = { x: spot.x, z: spot.z, score: spot.score, q: quality(spot.score), kind: target.kind, until: now + B.planTime, hold: 0 };
    stats.plans++;
  }

  /** The beacon errand a bot runs now (bots.js goal() asks after commands): a scouting trip, a plan, a flank walk or a hunt. */
  function goal(bot) {
    const p = bot.p, s = st.get(p);
    if (!p.alive || bot.camp || bot.hunt || bot.guard || bot.cmd || bot.trip || bot.inFight()) return null;
    const order = match.teams[p.team].order;
    if (order?.kind === 'defend' && bot.baseHit()) return null;
    const trip = match.teams[p.team].ai?.scoutTrip;
    if (trip && trip.id === p.id) return { kind: 'point', x: trip.x, z: trip.z, scout: true };
    if (!s) return null;
    if (s.plan) return { kind: 'point', x: s.plan.x, z: s.plan.z, beacon: true };
    if (s.walk) return { kind: 'point', x: s.walk.x, z: s.walk.z, beacon: true };
    if (s.hunt) return { kind: 'point', x: s.hunt.x, z: s.hunt.z, beaconHunt: true };
    return null;
  }

  /** The AI commander's flank scouts: one bot per flank (C.flankScouts), the free one nearest the flank point. */
  function assignScouts(team) {
    const ai = match.teams[team].ai;
    if (!ai || match.teams[team].commander !== null || !match.vision) return;
    ai.flankScouts ??= { left: [], right: [] };
    const bots = [...match.players.values()].filter((q) => q.team === team && q.bot && q.role === 'soldier');
    const taken = new Set([...ai.flankScouts.left, ...ai.flankScouts.right]);
    for (const [key, side] of [['left', -1], ['right', 1]]) {
      const list = ai.flankScouts[key] = ai.flankScouts[key].filter((id) => match.players.get(id)?.team === team);
      const pt = flankPoint(team, side);
      while (list.length < C.flankScouts) {
        const free = bots.filter((q) => !taken.has(q.id) && !ai.busy(q.id)).sort((a, b) => flat(a.pos, pt) - flat(b.pos, pt) || a.id - b.id)[0];
        if (!free) break;
        list.push(free.id); taken.add(free.id);
        stats.flankScouts++;
      }
      for (const id of list) stateOf(match.players.get(id)).duty = { side: key, x: pt.x, z: pt.z };
    }
  }

  match.aiVision = {
    intel: (team) => intelOf(match, team),
    goal,
    botState: (p) => stateOf(p),
    errand: (bot) => { const g = goal(bot); return !!(g && (g.scout || (g.beacon && st.get(bot.p)?.plan))); }, // { plan, walk, hunt, duty } of a bot (tests, tools)
    planted(p) { const s = st.get(p); if (s?.plan) { stats.placed[s.plan.q]++; s.plan = null; } else stats.placed.poor++; },
    stats,
  };

  return {
    id: 'ai-vision',

    tick(dt) {
      if (!match.vision) return;
      memAcc += dt;
      if (memAcc >= AV.memory.refresh) { memAcc = 0; intelOf(match, 0).update(); intelOf(match, 1).update(); }
      scoutAcc -= dt;
      if (scoutAcc <= 0) { scoutAcc = C.scoutThink; assignScouts(0); assignScouts(1); }
      for (const p of match.players.values()) if (p.bot && p.alive && p.role === 'soldier') think(p);
    },

    onSpawn(p) {
      const V = match.vision;
      if (!p.bot || !V) return;
      const s = stateOf(p);
      s.plan = null; s.walk = null; s.hunt = null;
      let teamHas = V.beacons(p.team).length;
      for (const q of match.players.values()) if (q.team === p.team && q !== p) teamHas += V.n(q);
      const k = botBuyCount(p.credits, { scout: !!s.duty, teamHas });
      if (k > 0) { const r = V.buy(p, k); if (typeof r === 'number') stats.bought += r; }
    },
  };
}
