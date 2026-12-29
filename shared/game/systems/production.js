// Production and the tech tree (DESIGN §17.21): each finished structure holds a queue of jobs (production-data.js): train a Warband unit,
// research a team-wide advance, or upgrade itself to Mark II. A job is paid when queued, refunded in full when cancelled, and half
// refunded when its structure falls. The effects of finished research and upgrades are applied here through the match's hooks.
//
// API (match.production): queue(team, sid, job) -> { ok } | { error }; cancel(team, sid, i) -> { refund } | { error };
//   check(team, sid, job) -> null | text; has(team, researchId); busy(team, researchId) (queued or done); fx(team, key) (the sum over finished
//   research); mark2(s); jobs(sid); supply(team) -> { used, cap }; rally(team, sid, x, z); stats.
// Wire (docs/ARCHITECTURE.md): client -> match `prod` { op: 'queue' | 'cancel' | 'rally', sid, job?, i?, x?, z? }; match -> own team `prod`
//   (the whole state, only when it changed); welcome.sys.production is the same record.

import { STRUCTURES, otherTeam } from '../data.js';
import { combineStats } from '../stats.js';
import { PRODUCTION as P, RESEARCH, RESEARCH_IDS, PRODUCTION_TEXT as T, UPGRADES, jobDef, jobName, missingStructures } from '../production-data.js';
import { SUPPLY } from '../warband-data.js';

const r1 = (v) => Math.round(v * 10) / 10;

export default function production(match) {
  const done = [new Set(), new Set()];
  const queues = new Map();           // structure id -> [{ id, def, left, paid }]
  const rallies = new Map();          // structure id -> { x, z }
  const sent = ['', ''];
  let syncAt = 0;
  const stats = { trained: 0, research: [[], []], upgrades: [0, 0], spent: [{ train: 0, research: 0, upgrade: 0 }, { train: 0, research: 0, upgrade: 0 }], cancelled: 0, lost: 0 };

  const has = (team, id) => done[team].has(id);
  const mark2 = (s) => s.mk === 2;
  /** The team's stronghold tier, 1 to 3. */
  const tierOf = (team) => RESEARCH_IDS.reduce((n, id) => (has(team, id) ? Math.max(n, RESEARCH[id].tier ?? 1) : n), 1);
  function fx(team, key) {
    let n = 0;
    for (const id of done[team]) n += RESEARCH[id].fx[key] ?? 0;
    return n;
  }
  function* teamJobs(team) {
    for (const [sid, q] of queues) {
      const s = match.structures.get(sid);
      if (s?.team === team) for (const j of q) yield { s, j };
    }
  }
  const busy = (team, id) => has(team, id) || [...teamJobs(team)].some(({ j }) => j.def.kind === 'research' && j.def.key === id);

  function supply(team) {
    let cap = SUPPLY.base + fx(team, 'supply'), works = 0, used = match.warband?.supplyUsed(team) ?? 0;
    for (const s of match.structures.values()) {
      if (s.team !== team || s.progress < 1) continue;
      if (s.type === 'works' && works++ < SUPPLY.worksMax) cap += SUPPLY.works;
      if (s.type === 'beacon') cap += SUPPLY.relay + (mark2(s) ? UPGRADES.beacon.fx.supply : 0);
    }
    for (const f of match.fields?.list?.() ?? []) if (f.owner === team) cap += SUPPLY.field;
    for (const { j } of teamJobs(team)) if (j.def.kind === 'train') used += j.def.supply;
    return { used, cap: Math.min(SUPPLY.cap, cap) };
  }

  /** Why `team` cannot queue `job` at structure sid now (a text), or null. price: false leaves the flux out. */
  function check(team, sid, job, { price = true } = {}) {
    if (match.over) return T.over;
    const s = match.structures.get(sid), def = s && s.team === team ? jobDef(job, s.type) : null;
    if (!def) return T.unknown;
    if (s.progress < 1) return T.building;
    const q = queues.get(sid) ?? [];
    if (q.length >= P.queue) return T.full;
    const need = missingStructures(def, match.teams[team].tech, team);
    if (need) return T.needs(need);
    if (def.kind === 'research') {
      if (busy(team, def.key)) return T.known;
      const after = (def.after ?? []).filter((r) => !has(team, r));
      if (after.length) return T.needs(after.map((r) => RESEARCH[r].names[team]).join(', '));
      if (def.group && Object.keys(RESEARCH).some((r) => RESEARCH[r].group === def.group && busy(team, r))) return T.exclusive;
    }
    if (def.kind === 'upgrade' && (mark2(s) || q.some((j) => j.def.kind === 'upgrade'))) return T.marked;
    if (def.kind === 'train') {
      if (!match.warband) return T.unknown;
      const u = supply(team);
      if (u.used + def.supply > u.cap) return T.supply(def.supply);
    }
    if (price && match.teams[team].flux < def.cost) return T.poor(def.cost);
    return null;
  }

  function queue(team, sid, job) {
    const error = check(team, sid, job);
    if (error) return { error };
    const s = match.structures.get(sid), def = jobDef(job, s.type);
    match.teams[team].flux -= def.cost;
    stats.spent[team][def.kind] += def.cost;
    if (!queues.has(sid)) queues.set(sid, []);
    queues.get(sid).push({ id: job, def, left: def.time * (def.kind === 'train' ? 1 + fx(team, 'trainTime') : 1), paid: def.cost });
    sync(team);
    return { ok: true };
  }

  function cancel(team, sid, i) {
    const s = match.structures.get(sid), q = queues.get(sid);
    if (!s || s.team !== team || !q || !Number.isInteger(i) || !q[i]) return { error: T.unknown };
    const [j] = q.splice(i, 1);
    if (!q.length) queues.delete(sid);
    match.teams[team].flux += j.paid;
    stats.spent[team][j.def.kind] -= j.paid;
    stats.cancelled++;
    sync(team);
    return { refund: j.paid };
  }

  function rally(team, sid, x, z) {
    const s = match.structures.get(sid);
    if (!s || s.team !== team || s.type !== 'works' || !Number.isFinite(x) || !Number.isFinite(z)) return { error: T.unknown };
    const max = match.map.radius - 60, l = Math.hypot(x, z), k = l > max ? max / l : 1;
    rallies.set(sid, { x: x * k, z: z * k });
    sync(team);
    return { ok: true };
  }

  /** A tier is up: the team's tech and everyone's view of its stronghold change. */
  function raise(team) {
    match.refreshTech(team);
    match.broadcast({ t: 'tier', team, tier: tierOf(team) });
  }
  /** Research `id` at once, unpaid (tests and tools). */
  function grant(team, id) {
    done[team].add(id);
    if (RESEARCH[id].tier) raise(team);
    sync(team);
  }

  function finish(s, j) {
    const team = s.team, def = j.def;
    if (def.kind === 'train') {
      match.warband.spawn(team, def.key, s, rallies.get(s.id) ?? null);
      stats.trained++;
      return;
    }
    if (def.kind === 'research') {
      done[team].add(def.key);
      stats.research[team].push([def.key, Math.round(match.time)]);
      if (def.tier) {
        raise(team);
        match.toTeam(otherTeam(team), { t: 'note', m: T.enemyTier(jobName(j.id, s.type, team)) });
      }
      if (def.fx.soldierTaken) for (const p of match.players.values()) if (p.alive && p.team === team && p.role === 'soldier') match.refreshStats(p);
      if (def.fx.unitHp) match.warband?.refit(team);
    } else {
      s.mk = 2;
      stats.upgrades[team]++;
      if (def.fx.hp) { const add = s.maxHp * (def.fx.hp - 1); s.maxHp += add; s.hp += add; match.dirty.add(s.id); }
    }
    match.toTeam(team, { t: 'note', m: T.done(jobName(j.id, s.type, team)) });
  }

  // ---------------------------------------------------------------- wire

  function state(team) {
    const q = [], mk = [], rl = [];
    for (const [sid, list] of queues) if (match.structures.get(sid)?.team === team) q.push([sid, list.map((j) => [j.id, r1(j.left)])]);
    for (const s of match.structures.values()) if (s.team === team && mark2(s)) mk.push([s.id, Math.ceil(s.maxHp)]);
    for (const [sid, at] of rallies) if (match.structures.get(sid)?.team === team) rl.push([sid, r1(at.x), r1(at.z)]);
    const u = supply(team);
    return { done: [...done[team]], q, mk, rl, sup: [u.used, u.cap] };
  }
  /** Tells the team when its state changed. The time left is not part of the comparison: clients count it down. */
  function sync(team) {
    const st = state(team), key = JSON.stringify({ ...st, q: st.q.map(([sid, l]) => [sid, l.map((j) => j[0])]) });
    if (key === sent[team]) return;
    sent[team] = key;
    match.toTeam(team, { t: 'prod', ...st });
  }

  // ---------------------------------------------------------------- effects over time

  function upkeep(dt) {
    for (const team of [0, 1]) {
      if (!fx(team, 'selfRepair')) continue;
      for (const s of match.structures.values()) {
        if (s.team !== team || s.progress < 1 || s.hp >= s.maxHp || match.time - s.lastHit < P.selfRepair.calm) continue;
        s.hp = Math.min(s.maxHp, s.hp + s.maxHp * P.selfRepair.perSecond * dt);
        match.dirty.add(s.id);
      }
    }
    const F = P.forward;
    for (const s of match.structures.values()) {
      if (s.type !== 'beacon' || !mark2(s) || s.progress < 1) continue;
      for (const p of match.players.values()) {
        if (p.alive && p.team === s.team && p.role === 'soldier' && p.hp < p.maxHp && Math.hypot(p.pos.x - s.x, p.pos.z - s.z) < F.range) p.hp = Math.min(p.maxHp, p.hp + p.maxHp * F.heal * dt);
      }
      match.warband?.mend(s.team, s.x, s.z, F.range, F.heal * dt);
    }
  }

  match.production = { queue, cancel, check, has, busy, tierOf, grant, fx, mark2, supply, rally, stats, jobs: (sid) => (queues.get(sid) ?? []).map((j) => ({ id: j.id, left: j.left, kind: j.def.kind, key: j.def.key })), teamJobs: (team) => [...teamJobs(team)].map(({ s, j }) => ({ sid: s.id, id: j.id, kind: j.def.kind })) };

  const say = (p, r) => { if (r.error) p.client?.send({ t: 'err', m: r.error }); };
  return {
    id: 'production',

    tick(dt) {
      for (const [sid, q] of queues) {
        const s = match.structures.get(sid);
        if (!s) { queues.delete(sid); continue; }
        const j = q[0];
        j.left -= dt;
        if (j.left > 0) continue;
        q.shift();
        if (!q.length) queues.delete(sid);
        finish(s, j);
        sync(s.team);
      }
      upkeep(dt);
      if (match.time >= syncAt) { syncAt = match.time + P.syncEvery; sync(0); sync(1); }
    },

    onStructureDestroyed(s) {
      const q = queues.get(s.id);
      queues.delete(s.id); rallies.delete(s.id);
      if (!q) return;
      stats.lost += q.length;
      match.teams[s.team].flux += q.reduce((n, j) => n + j.paid, 0) * P.lostRefund;
    },

    teamTech(tech, team) {
      for (const id of done[team]) if (RESEARCH[id].tier) tech.add(id);
      return tech;
    },

    teamIncome(amount, team, s) {
      return s?.type === 'extractor' ? amount * (1 + fx(team, 'extractorIncome')) * (mark2(s) ? 1 + UPGRADES.extractor.fx.income : 1) : amount;
    },
    buildTime(t, team) { return t * (1 + fx(team, 'buildTime')); },
    turretRange(r, s) { return r * (1 + fx(s.team, 'turretRange')); },
    powerCost(c, team) { const k = fx(team, 'powerCost'); return k ? Math.round(c * (1 + k)) : c; },
    workerCap(n, team) { return n + fx(team, 'workerCap'); },
    workerStats(st, team) { return { carry: st.carry + fx(team, 'carry'), speed: st.speed * (1 + fx(team, 'haulerSpeed')) }; },
    playerStats(st, p) { const k = fx(p.team, 'soldierTaken'); return k ? combineStats(st, { dmgTaken: 1 + k }) : st; },
    modifyPlayerDamage(dmg, v, attacker, weapon, s) { return s?.mk === 2 && STRUCTURES[s.type]?.turret ? dmg * (1 + (UPGRADES[s.type]?.fx.turretDamage ?? 0)) : dmg; },

    messages: {
      prod(p, msg) {
        if (p.role !== 'commander') return;
        const sid = Number(msg.sid);
        if (msg.op === 'queue') say(p, queue(p.team, sid, msg.job));
        else if (msg.op === 'cancel') say(p, cancel(p.team, sid, Number(msg.i)));
        else if (msg.op === 'rally') say(p, rally(p.team, sid, Number(msg.x), Number(msg.z)));
      },
    },

    welcome(p) { return { ...state(p.team), tiers: [tierOf(0), tierOf(1)] }; },
  };
}
