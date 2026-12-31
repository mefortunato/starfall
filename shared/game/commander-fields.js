// The AI commander and Control Fields (P3.6, DESIGN §8): plans around capture windows, defends held fields, guards pad outposts and keeps
// its pad spending in check. Called by CommanderAI (commander.js) from four small hooks: fieldThink (its own timer), fieldOrders (in
// giveOrders, before the structure waves), padBuildBlocked / padBuilt (in buildOutpost) and fieldBusy (in busy). Numbers: fields-data.js
// FIELD_PLAN and OUTPOSTS.ai.
//
// Under the fog: what it knows of the enemy near a field is its team's memory (ai-vision.js intelOf: soldiers seen lately, structures as
// last seen) plus what every player is told (owners, held-since times, windows and their zone counts, dominance). The field of the next
// window is predicted from that public data (oldest last window, then held longest) before the announcement, so a wave can be on its way.
//
//  - fieldThink: scores every window that is announced or open and the predicted next one (fieldScore: type value, majority / all /
//    bounty / keeping a majority, distance, remembered enemies and turrets) and keeps one op: ai.fieldOp = { n, stance 'attack' | 'defend',
//    score, openAt, closeAt, predicted, commit, since }. A committed op takes the main wave (fieldOrders); every op grows the window's share
//    of the team's bots (bot-fields.js reads ai.fieldOp). It also runs the field guard: ai.fieldGuard = { n, x, z, members: Set(ids),
//    since, calmAt }, a few bots sent to a held field whose pad structures are hit or where enemy soldiers were seen (bot-fields.js goal).
//  - fieldOrders: the committed wave stages short of the field so it arrives as the window opens, then attacks into the zone; the AI marks
//    the enemies there, strikes a clump of seen enemy soldiers (or a seen enemy pad turret) and surges its own hurt holders.
//  - padBuildBlocked: a team-wide cap of live pad structures, a per-hold build budget, a pause after a loss and no build while the field is
//    under attack.

import { FIELD_PLAN as P, OUTPOSTS as OUT, WINDOWS as W } from './fields-data.js';
import { POWERS, STRUCTURES } from './data.js';
import { intelOf, knows } from './ai-vision.js';
import { AI_VISION } from './ai-vision-data.js';
import { fieldFree } from './bot-fields.js';
import { endParty as endCampParty, partyOf as campParty } from './bot-camps.js';

const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/** The sim's counters for one AI commander's field decisions (ai.stats.fields). */
export function fieldStats(ai) {
  return (ai.stats.fields ??= {
    ops: 0, attack: 0, defend: 0, predicted: 0, predictedRight: 0, commits: 0, onTime: 0, late: 0, commitSeconds: 0, called: 0,
    guards: 0, strikes: 0, surges: 0, marks: 0, padBuilds: 0, padSkips: { maxLive: 0, perHold: 0, rebuild: 0, threat: 0 },
  });
}

// ---------------------------------------------------------------- pure parts (tests call these directly)

/**
 * What field view v is worth to `team` now: { stance, score }. c = { held: [fields held per team], total, dom: [dominance per team],
 * base: { x, z } (own stronghold), foes (enemy soldiers remembered near it), turrets (enemy turrets remembered on its pads), inZone (enemy
 * soldiers in its zone, public while its window is open) }.
 */
export function fieldScore(v, team, c, D = P) {
  const enemy = 1 - team, mine = c.held[team], theirs = c.held[enemy], total = c.total;
  const majority = (k) => k * 2 > total;
  let s = D.value[v.type] ?? 0.5;
  const dist = flat(v, c.base) * D.distPer;
  if (v.owner === team) {
    if (majority(mine) && !majority(mine - 1)) s += D.keep;          // losing it costs the majority
    if (mine === total) s += D.keep;                                  // losing it gives the enemy its Bulwark back
    const threat = (c.foes ?? 0) + (c.inZone ?? 0);
    s = threat ? s + threat * D.foePer : s * D.defendCalm;
    return { stance: 'defend', score: s - dist };
  }
  if (mine === 0) s += D.none;
  if (majority(mine + 1) && !majority(mine)) s += D.majority;
  if (mine + 1 === total) s += D.all;
  if (v.owner === enemy && majority(theirs) && !majority(theirs - 1)) s += D.breakMajority;
  if (v.owner === enemy && (c.dom?.[enemy] ?? 0) > (c.dom?.[team] ?? 0)) s += D.bounty;
  s -= (c.foes ?? 0) * D.foePer + (c.turrets ?? 0) * D.turretPer;
  return { stance: 'attack', score: s - dist };
}

/**
 * The fields the next window may open, from public data: every field without a window for the opening window, else those whose last
 * window is oldest, then held longest (neutral first). More than one: the seed breaks the tie and the AI cannot know it.
 */
export function predictNext(views, next) {
  if (!next) return [];
  const free = views.filter((v) => !v.win);
  if (next.kind === 'opening' || !free.length) return next.kind === 'opening' ? free : [];
  const last = Math.min(...free.map((v) => v.last ?? -1e9));
  const old = free.filter((v) => (v.last ?? -1e9) === last);
  const since = Math.min(...old.map((v) => v.since));
  return old.filter((v) => v.since === since);
}

/** Where a committed wave waits for a window: `stage` m short of the field toward the own stronghold. */
export function stagePoint(v, base, D = P) {
  const l = flat(v, base) || 1, k = Math.min(1, D.stage / l);
  return { x: v.x + (base.x - v.x) * k, z: v.z + (base.z - v.z) * k };
}

// ---------------------------------------------------------------- what the team knows about a field

export function fieldIntel(ai, intel = intelOf(ai.m, ai.team)) {
  const m = ai.m, team = ai.team, now = m.time;
  const foes = intel.soldiers().filter((e) => now - e.at <= P.foeAge);
  const turrets = intel.structures().filter((e) => STRUCTURES[e.type]?.turret && e.type !== 'stronghold');
  const views = m.fields.list(team).filter((v) => knows(m, team, 'field', v.n)); // U.4: only discovered fields
  const held = [0, 1].map((t) => views.filter((v) => v.owner === t).length);
  const dom = [0, 1].map((t) => m.dominance?.dominance?.(t) ?? 0);
  const of = (v) => ({
    held, total: views.length, dom, base: ai.base,
    foes: foes.filter((e) => flat(e, v) <= P.near).length,
    turrets: turrets.filter((e) => flat(e, v) <= v.radius).length,
    inZone: v.win && v.win.state !== 'announced' ? v.counts[1 - team] : 0,
  });
  return { views, foes, of };
}

// ---------------------------------------------------------------- the plan (its own timer)

export function fieldThink(ai) {
  const m = ai.m, team = ai.team, fs = m.fields;
  if (!fs || !ai.base || m.over || !fs.list().length) return;
  if (m.lateGame && !P.lateGame) { ai.fieldOp = null; ai.fieldGuard = null; return; } // the Hive Surge: everything goes at the strongholds
  const st = fieldStats(ai), now = m.time, intel = intelOf(m, team);
  const k = fieldIntel(ai, intel);
  const cands = [];
  for (const v of k.views) if (v.win) cands.push({ v, openAt: v.win.openAt, closeAt: v.win.closeAt, predicted: false });
  const nx = fs.nextWindow(team);
  if (nx && !nx.announced && nx.at - now <= P.prepare) {
    const guess = predictNext(k.views, nx), sure = nx.kind === 'opening' || guess.length === 1; // a tie: the seed decides, so wait for the announcement
    for (const v of guess) cands.push({ v, openAt: nx.at, closeAt: nx.at + (nx.kind === 'opening' ? W.openingSeconds : W.seconds), predicted: true, sure });
  }
  for (const c of cands) Object.assign(c, fieldScore(c.v, team, k.of(c.v)));

  let op = ai.fieldOp;
  if (op) {
    const v = fs.get(op.n);
    const mine = cands.find((c) => c.v.n === op.n && c.predicted === op.predicted)
      ?? (op.predicted ? cands.find((c) => c.v.n === op.n && !c.predicted) : null);
    if (op.predicted && v.win) { if (!op.counted) { op.counted = true; st.predictedRight++; } }
    if (!mine) endOp(ai);                                         // its window closed, or the prediction was wrong
    else Object.assign(op, { score: mine.score, stance: mine.stance, predicted: mine.predicted, sure: mine.sure !== false, openAt: mine.openAt, closeAt: mine.closeAt });
    op = ai.fieldOp;
  }
  const best = cands.reduce((b, c) => (!b || c.score > b.score ? c : b), null);
  if (best && (!op || best.score > op.score + 0.4)) {
    if (op) endOp(ai);
    op = ai.fieldOp = { n: best.v.n, stance: best.stance, score: best.score, openAt: best.openAt, closeAt: best.closeAt, predicted: best.predicted, sure: best.sure !== false, since: now, commit: false };
    st.ops++;
    st[best.stance]++;
    if (best.predicted) st.predicted++;
  }
  if (op) {
    const budget = P.maxCommitShare * Math.max(0, now - W.openingAt);
    const was = op.commit;
    op.commit = op.score >= P.commit - (was ? P.commitHold : 0) && op.sure && (!m.lateGame || P.lateGame) && (was || st.commitSeconds <= budget);
    if (op.commit && !was) { st.commits++; if (!ai.wave?.back) ai.wave = null; }
    const v = fs.get(op.n);
    const open = !!v.win && v.win.state !== 'announced';
    op.due = op.commit && (open || op.openAt - now <= travelTo(ai, stagePoint(v, ai.base)) + P.lead);
    if (op.commit && !op.checked && open) {
      op.checked = true; // was the wave there (staged or in the zone) when the window opened?
      let there = 0;
      for (const p of m.players.values()) if (p.team === team && p.alive && p.role === 'soldier' && flat(p.pos, v) <= P.stage + 10) there++;
      if (there >= 2) st.onTime++; else st.late++;
    }
  }
  guardThink(ai, k, intel, st);
}

function endOp(ai) {
  if (ai.fieldOp?.commit && !ai.wave?.back) ai.wave = null; // the wave regroups for its next target
  ai.fieldOp = null;
}

/** Is soldier id in the field guard? */
export const fieldBusy = (ai, id) => !!ai.fieldGuard?.members.has(id);

function guardThink(ai, k, intel, st) {
  const m = ai.m, team = ai.team, now = m.time, G = P.guard, fo = m.fieldOutposts;
  const threatAt = (v) => {
    const pads = fo ? fo.onPads(team).filter((o) => o.field.n === v.n) : [];
    const hit = pads.some((o) => now - (o.s.lastHit ?? -1e9) < G.hitAge);
    const foes = k.foes.filter((e) => flat(e, v) <= P.near).length;
    return { pads: pads.length, threat: hit || foes >= G.minFoes, foes };
  };
  const g = ai.fieldGuard;
  if (g) {
    const v = m.fields.get(g.n);
    for (const id of [...g.members]) { const q = m.players.get(id); if (!q?.alive || q.team !== team) g.members.delete(id); }
    if (threatAt(v).threat) g.calmAt = now;
    if (v.owner !== team || now - g.calmAt > G.calm || now - g.since > G.max || !g.members.size) ai.fieldGuard = null;
    return;
  }
  for (const v of k.views) {
    if (v.owner !== team) continue;
    if (ai.fieldOp?.commit && ai.fieldOp.n === v.n) continue;          // the wave is on it already
    const t = threatAt(v);
    if (t.pads < G.minPads || !t.threat) continue;
    const size = Math.max(G.size, Math.min(G.sizeMax, t.foes));
    const pick = [...m.players.values()]
      .filter((p) => p.team === team && p.bot && p.alive && p.role === 'soldier' && fieldFree(p.bot) && !ai.busy(p.id) && flat(p.pos, v) <= G.maxDist)
      .sort((a, b) => flat(a.pos, v) - flat(b.pos, v) || a.id - b.id).slice(0, size).map((p) => p.id);
    if (!pick.length) continue;
    ai.fieldGuard = { n: v.n, x: v.x, z: v.z, members: new Set(pick), since: now, calmAt: now };
    st.guards++;
    return;
  }
}

// ---------------------------------------------------------------- orders (from giveOrders)

/** Seconds the team's free soldiers (their median) need to reach a point. */
function travelTo(ai, pt) {
  const m = ai.m, team = ai.team;
  const d = [...m.players.values()].filter((p) => p.team === team && p.alive && p.role === 'soldier' && !ai.busy(p.id)).map((p) => flat(p.pos, pt)).sort((a, b) => a - b);
  return (d.length ? d[Math.floor(d.length / 2)] : flat(ai.base, pt)) / P.pace;
}

/** A committed wave is on its way to (or at) a field: the AI starts no hunting or camp party meanwhile (commander.js giveOrders). */
export const fieldWaveDue = (ai) => !!ai.fieldOp?.due;

/** The committed wave's order for the field op; true when it gave one (the structure wave waits). */
export function fieldOrders(ai, intel = intelOf(ai.m, ai.team), dt = 6) {
  const m = ai.m, team = ai.team, op = ai.fieldOp;
  if (!op?.commit || !ai.base) return false;
  const v = m.fields.get(op.n, ai.team);
  if (!v) return false;
  const st = fieldStats(ai);
  const open = !!v.win && v.win.state !== 'announced';
  if (!op.due) return false;                                          // not yet: the waves go on
  if (ai.party) { ai.party = null; ai.partyAt = m.time; st.called++; } // the hunters and the camp party join the wave
  if (campParty(m, team)) { endCampParty(m, team, 'field'); st.called++; }
  if (!open) {
    const stage = stagePoint(v, ai.base);
    ai.order({ kind: 'move', x: stage.x, z: stage.z });
  } else {
    ai.order({ kind: 'attack', x: v.x, z: v.z });
    if (ai.markThink && ai.markAt !== undefined) { const before = ai.stats.marks; ai.markThink({ x: v.x, z: v.z }); if (ai.stats.marks > before) st.marks++; }
    fieldPowers(ai, v, intel, st);
  }
  ai.wave = null;
  st.commitSeconds += dt;
  return true;
}

/** Orbital strike on a clump of seen enemy soldiers in or at the zone (else a seen enemy pad turret); Nano Surge on hurt own holders. */
export function fieldPowers(ai, v, intel, st = fieldStats(ai)) {
  const m = ai.m, team = ai.team, t = m.teams[team], now = m.time, S = P.strike, U = P.surge;
  if ((t.cooldowns.strike || 0) <= now && t.flux >= m.powerCost(team, 'strike') + S.reserve) {
    const R = POWERS.strike.radius;
    const foes = [...m.players.values()].filter((p) => p.team !== team && p.alive && p.role === 'soldier' && flat(p.pos, v) <= v.radius + S.reach && intel.sees(p));
    let best = null, bn = 0;
    for (const p of foes) {
      const n = foes.filter((q) => flat(q.pos, p.pos) <= R * 0.7).length;
      if (n > bn) { bn = n; best = p.pos; }
    }
    let at = bn >= S.minFoes ? best : null;
    if (!at && S.turret && v.owner !== team) {
      const fresh = intel.structures().find((e) => STRUCTURES[e.type]?.turret && flat(e, v) <= v.radius && intel.conf(e) >= AI_VISION.commander.strikeConf);
      if (fresh) at = fresh;
    }
    if (at && m.usePower(team, 'strike', at.x, at.z) === true) st.strikes++;
  }
  if ((t.cooldowns.surge || 0) <= now && t.flux >= m.powerCost(team, 'surge') + U.reserve) {
    const hurt = [...m.players.values()].filter((p) => p.team === team && p.alive && p.role === 'soldier' && flat(p.pos, v) <= v.radius && p.maxHp > 0 && p.hp / p.maxHp < U.hurt);
    if (hurt.length >= U.minAllies) {
      const x = hurt.reduce((s, p) => s + p.pos.x, 0) / hurt.length, z = hurt.reduce((s, p) => s + p.pos.z, 0) / hurt.length;
      if (m.usePower(team, 'surge', x, z) === true) st.surges++;
    }
  }
}

// ---------------------------------------------------------------- pad spending (from buildOutpost)

/**
 * Why the AI should not build on field view f now (a reason key of padSkips) or null. have = the team's structures on f's pads now.
 * Keeps ai.padLog[n] = { since, builds, count, lostAt } per held field.
 */
export function padBuildBlocked(ai, f, have) {
  const m = ai.m, team = ai.team, now = m.time, A = OUT.ai, fo = m.fieldOutposts, st = fieldStats(ai);
  const log = (ai.padLog ??= {});
  let rec = log[f.n];
  if (!rec || rec.since !== f.since) rec = log[f.n] = { since: f.since, builds: 0, count: have.length, lostAt: -1e9 };
  if (have.length < rec.count) rec.lostAt = now;
  rec.count = have.length;
  const skip = (why) => { st.padSkips[why]++; return why; };
  if (fo.onPads(team).length >= A.maxLive) return skip('maxLive');
  if (rec.builds >= A.perHold) return skip('perHold');
  if (now - rec.lostAt < A.rebuildDelay) return skip('rebuild');
  const hit = fo.onPads(team).some((o) => o.field.n === f.n && now - (o.s.lastHit ?? -1e9) < A.hitAge);
  const foes = intelOf(m, team).soldiers().some((e) => now - e.at <= A.foeAge && flat(e, f) <= A.foeNear);
  if (hit || foes) return skip('threat');
  return null;
}

/** buildOutpost placed a structure on field f. */
export function padBuilt(ai, f) {
  const rec = ai.padLog?.[f.n];
  if (rec) { rec.builds++; rec.count++; }
  fieldStats(ai).padBuilds++;
}
