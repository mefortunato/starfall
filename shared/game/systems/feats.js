// Feats and catalysts (DESIGN §11.1, work package P6.1). Every player of a match, people and bots alike (and the AI commander, as
// a pseudo player per team), works on feats: counters fed by the hooks other systems already raise (kills, attacks, heals, alien
// kills, field flips...) and by a light poll (Control Field presence, the Vault, backpack crates, the team's alien level).
// Feats, goals and the catalyst family of each are data in ../feats-data.js. This system runs in every match, solo included, so
// AI-only sims exercise it; whether anything is KEPT is decided elsewhere: only a lobby match with a database (settings.draft)
// marks its result `persist`, and server/outcome.js writes the catalysts of accounts (never guests) in the settle transaction.
//
// Award rule: a player earns one catalyst of the feat's family per feat achieved, in the order the feats were achieved, at most
// FEAT_RULES.maxFeatCatalysts (3), plus FEAT_RULES.winCatalysts (1) when their team won. The win catalyst's family is the player's
// best family by feat progress (sum over a family's feats of min(1, value / goal)); soldiers never get Command, commanders may.
// Ties between families are broken by a seeded draw (mulberry32 of the match seed and the player id), never Math.random.
// Someone who left the match earns nothing (leaving is a loss).
//
// API (match.feats): { result() -> { winner, persist, players: [{ pid, name, team, bot, ai, role, done: [feat id], awards:
//   [{ family, feat: id | null, win: bool }], progress: { family: number } }] }, progress(p) -> [{ id, value, goal, done }], stats }.
// result() is final once the match is over; before that (an abandoned match) it is computed with no winner.
// No messages of its own: the server sends `feats` to each account after the stash was written (server/outcome.js).

import { FEATS, FEAT_RULES as R, FAMILIES } from '../feats-data.js';
import { STRUCTURES } from '../data.js';
import { INVENTORY } from '../inventory-data.js';
import { mulberry32 } from '../../terrain.js';

const FEAT_BY_METRIC = new Map();
for (const f of FEATS) { if (!FEAT_BY_METRIC.has(f.metric)) FEAT_BY_METRIC.set(f.metric, []); FEAT_BY_METRIC.get(f.metric).push(f); }
const LIFE = new Set(FEATS.filter((f) => f.life).map((f) => f.metric));
const FEAT_IDS = new Map(FEATS.map((f, i) => [f.id, i]));

/** Progress of one feat in 0..1. */
export const featProgress = (f, value) => Math.min(1, (value || 0) / f.goal);

/**
 * The award list of one player. row = { id, role, done: Map(feat id -> order), m: { metric: value } }.
 * Pure: the win catalyst's family tie break only uses `seed` and the player id.
 */
export function awardsFor(row, { won, seed }) {
  const earned = [...row.done].sort((a, b) => a[1] - b[1] || FEAT_IDS.get(a[0]) - FEAT_IDS.get(b[0])).slice(0, R.maxFeatCatalysts);
  const awards = earned.map(([id]) => ({ family: FEATS[FEAT_IDS.get(id)].family, feat: id, win: false }));
  const progress = Object.fromEntries(FAMILIES.map((fam) => [fam, 0]));
  for (const f of FEATS) progress[f.family] += featProgress(f, row.m[f.metric]);
  if (won && R.winCatalysts > 0) {
    const rnd = mulberry32((seed ^ R.catalystSalt ^ Math.imul(row.id + 1009, 0x9e3779b1)) >>> 0);
    const tie = Object.fromEntries(FAMILIES.map((fam) => [fam, rnd()]));
    const pool = FAMILIES.filter((fam) => row.role === 'commander' || fam !== 'command');
    pool.sort((a, b) => progress[b] - progress[a] || tie[a] - tie[b]);
    for (let i = 0; i < R.winCatalysts; i++) awards.push({ family: pool[0], feat: null, win: true });
  }
  return { awards, progress };
}

export default function feats(match) {
  const rows = new Map();          // player id (or -1 - team for the AI commander) -> row
  let order = 0;                   // the sequence feats are achieved in
  const stats = { done: [0, 0], byFeat: {}, catalysts: [0, 0], wins: [0, 0], players: [0, 0], withAny: [0, 0] };
  const seenVault = new Set();
  const backpacks = new Map();     // crate id -> { x, z, until }
  const openFields = new Set();    // field numbers whose window was open at the last poll
  const aloneBy = new Map();       // field n -> { pid, s }
  let clock = 0, final = null;

  const isPlayer = (p) => !!p && match.players.get(p.id) === p;
  const metricVal = (row, metric) => row.m[metric] || 0;

  function row(p) {
    if (!isPlayer(p)) return null;
    let r = rows.get(p.id);
    if (!r) rows.set(p.id, r = { id: p.id, name: p.name, team: p.team, bot: !!p.bot, ai: false, role: p.role, m: {}, life: {}, done: new Map() });
    r.team = p.team; r.role = p.role; r.name = p.name;
    return r;
  }
  function aiRow(team) {
    const id = -1 - team;
    let r = rows.get(id);
    if (!r) rows.set(id, r = { id, name: R.aiCommander.name, team, bot: true, ai: true, role: 'commander', m: {}, life: {}, done: new Map() });
    return r;
  }

  function reached(r, metric) {
    for (const f of FEAT_BY_METRIC.get(metric) ?? []) {
      if (!r.done.has(f.id) && metricVal(r, metric) >= f.goal) r.done.set(f.id, order++);
    }
  }
  /** Adds n to a counter (life counters count the current life; the match value is the best life). */
  function add(r, metric, n) {
    if (!r || !(n > 0)) return;
    if (LIFE.has(metric)) { r.life[metric] = (r.life[metric] || 0) + n; r.m[metric] = Math.max(r.m[metric] || 0, r.life[metric]); }
    else r.m[metric] = (r.m[metric] || 0) + n;
    reached(r, metric);
  }
  function best(r, metric, v) {
    if (!r || !(v > (r.m[metric] || 0))) return;
    r.m[metric] = v;
    reached(r, metric);
  }

  const soldiersNear = (x, z, radius) => [...match.players.values()].filter((q) => q.alive && q.role === 'soldier' && Math.hypot(q.pos.x - x, q.pos.z - z) <= radius);

  // ---------------------------------------------------------------- polled counters

  function pollFields() {
    const open = new Set();
    for (const v of match.fields?.windows?.() ?? []) {
      if (v.win?.state !== 'open' && v.win?.state !== 'extended') continue;
      open.add(v.n);
      const inside = soldiersNear(v.x, v.z, v.radius);
      const a = aloneBy.get(v.n);
      if (inside.length === 1) {
        const who = inside[0];
        if (a?.pid === who.id) a.s += R.tickSeconds; else aloneBy.set(v.n, { pid: who.id, s: R.tickSeconds });
        best(row(who), 'fieldAlone', aloneBy.get(v.n).s);
      } else aloneBy.delete(v.n);
    }
    for (const n of openFields) {
      if (open.has(n)) continue;
      aloneBy.delete(n);
      const v = match.fields.get(n);
      if (v && v.owner >= 0) for (const q of soldiersNear(v.x, v.z, v.radius)) if (q.team === v.owner) best(row(q), 'fieldHeld', 1);
    }
    openFields.clear();
    for (const n of open) openFields.add(n);
  }

  function pollVault() {
    for (const t of [0, 1]) {
      for (const e of match.vault?.list?.(t) ?? []) {
        const key = `${t}:${e.id}`;
        if (seenVault.has(key)) continue;
        seenVault.add(key);
        add(row(match.players.get(e.by)), 'banked', 1);
      }
    }
  }

  /** Backpack crates are looked at every tick: one that vanished before its time was picked up by whoever stands next to it. */
  function pollBackpacks() {
    const crates = match.inventory?.crates;
    if (!crates) return;
    for (const [id, c] of backpacks) {
      if (crates.has(id)) continue;
      backpacks.delete(id);
      if (c.until !== null && c.until <= match.time + 0.1) continue; // it expired
      let who = null, dist = R.backpackReach + INVENTORY.pickupRange;
      for (const q of match.players.values()) {
        if (!q.alive || q.role !== 'soldier') continue;
        const d = Math.hypot(q.pos.x - c.x, q.pos.z - c.z);
        if (d <= dist) { dist = d; who = q; }
      }
      add(row(who), 'backpacks', 1);
    }
    for (const c of crates.values()) if (c.kind === 'backpack' && !backpacks.has(c.id)) backpacks.set(c.id, { x: c.x, z: c.z, until: c.until ?? null });
  }

  function pollCommanders() {
    for (const t of match.teams) {
      const level = match.perks?.level?.(t.id) ?? 0;
      const cmd = t.commander !== null ? match.players.get(t.commander) : null;
      best(cmd ? row(cmd) : aiRow(t.id), 'alienLevel', level);
    }
  }

  // ---------------------------------------------------------------- results

  function compute(winner) {
    const seed = match.seed;
    const players = [];
    for (const r of [...rows.values()].sort((a, b) => a.id - b.id)) {
      const { awards, progress } = awardsFor(r, { won: winner !== null && winner === r.team, seed });
      players.push({ pid: r.id, name: r.name, team: r.team, bot: r.bot, ai: r.ai, role: r.role, done: [...r.done].sort((a, b) => a[1] - b[1]).map(([id]) => id), awards, progress });
    }
    return { winner, persist: !!match.settings?.draft, players };
  }

  function book(res) {
    for (const p of res.players) {
      stats.players[p.team]++;
      if (p.awards.length) stats.withAny[p.team]++;
      stats.done[p.team] += p.done.length;
      for (const id of p.done) stats.byFeat[id] = (stats.byFeat[id] || 0) + 1;
      stats.catalysts[p.team] += p.awards.length;
      stats.wins[p.team] += p.awards.filter((a) => a.win).length;
    }
  }

  match.feats = {
    result: () => final ?? compute(null),
    progress: (p) => {
      const r = rows.get(p?.id);
      return FEATS.map((f) => ({ id: f.id, value: Math.round((r?.m[f.metric] || 0) * 10) / 10, goal: f.goal, done: !!r?.done.has(f.id) }));
    },
    stats,
  };

  return {
    id: 'feats',

    onLeave(p) { rows.delete(p.id); },

    onSpawn(p) { const r = row(p); if (r) r.life = {}; },

    onKill(victim, killer, weapon, structure) {
      const v = row(victim);
      if (v) v.life = {};
      if (structure || !isPlayer(killer) || killer.id === victim.id || killer.team === victim.team) return;
      const k = row(killer);
      add(k, 'kills', 1);
      add(k, 'streak', 1);
      if (Math.hypot(killer.pos.x - victim.pos.x, killer.pos.z - victim.pos.z) >= R.farKillMeters) add(k, 'farKills', 1);
    },

    onAttack(attacker, targetId, result, info) {
      const a = row(attacker);
      if (!a || !result) return;
      if (info?.heal) {
        if (!(result.n > 0)) return;
        if (/^p\d+$/.test(targetId)) { if (targetId !== `p${attacker.id}`) add(a, 'healed', result.n); }
        else if (/^s\d+$/.test(targetId)) add(a, 'repaired', result.n);
      } else if (result.r === 2) add(a, 'crits', 1);
    },

    // These two only watch: the damage they were given is the damage that lands (this system is the last one in the list).
    modifyStructureDamage(dmg, s, attacker) {
      const a = row(attacker);
      if (a && s.team !== attacker.team && s.hp > 0) add(a, 'structDamage', Math.min(dmg, s.hp));
      return dmg;
    },
    modifyPlayerDamage(dmg, victim, attacker) {
      if (attacker && attacker.team === victim.team) return dmg;
      add(row(victim), 'takenLife', Math.min(dmg, Math.max(0, victim.hp)));
      return dmg;
    },

    onStructureDestroyed(s, by) {
      if (isPlayer(by) && by.team !== s.team && STRUCTURES[s.type]?.turret) add(row(by), 'turrets', 1);
    },

    onAlienKilled(alien, killer) {
      if (!isPlayer(killer)) return;
      if (alien.type === 'broodmother') add(row(killer), 'broodmothers', 1);
      else if (alien.type === 'tyrant') add(row(killer), 'tyrant', 1);
    },

    onFieldFlip(field, from, to, capturers) {
      for (const p of capturers ?? []) add(row(p), 'captures', 1);
    },

    tick(dt) {
      pollBackpacks();
      clock += dt;
      if (clock < R.tickSeconds) return;
      clock -= R.tickSeconds;
      for (const p of match.players.values()) row(p);
      pollFields();
      pollVault();
      pollCommanders();
    },

    onFinish(over) {
      pollCommanders();
      for (const t of match.teams) {
        const cmd = t.commander !== null ? match.players.get(t.commander) : null;
        const r = cmd ? row(cmd) : aiRow(t.id);
        if (over.winner !== t.id || !r) continue;
        add(r, 'commandWin', 1);
        if ((t.built || 0) < R.leanBuildings) add(r, 'leanWin', 1);
      }
      // A team that has a person as commander has no AI commander row to report.
      for (const t of match.teams) if (t.commander !== null) rows.delete(-1 - t.id);
      final = compute(over.winner);
      book(final);
    },
  };
}
