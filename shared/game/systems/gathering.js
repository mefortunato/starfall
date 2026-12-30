// The gathering system (N.6a, DESIGN §17.7): soldiers physically gather ore at seams and carry it home to pay the team's flux.
//
//  * Seams: 6 mirrored pairs at most (economy.js generateSeams: 2 safe near each base, 2 on the flanks, 2 beside camps or
//    outposts, richer and guarded). Each holds a finite stock that regrows slowly (economy-data.js ECONOMY.kinds).
//  * Gather: the action `item.gather` (C.2 action message; listed by this system only within ECONOMY.gather.range of a seam
//    with stock, while not full). A cast of ECONOMY.gather.cast s; moving or any damage breaks it; at its end the soldier
//    takes up to one chunk (the stock and the room in the pack limit it).
//  * Carry: up to ECONOMY.carry.capacity. Full = the speed stat x ECONOMY.carry.fullSpeed and no sprint (canSprint hook:
//    people through the stamina system's moveCheck, bots through their meter, the client predicts the same).
//  * Delivery: walking within ECONOMY.deliver.range of the own stronghold's edge, or DEPOT.deliverRange of a finished own Ore Depot
//    (N6d, STRUCTURES.depot), pays the carried ore as team flux at once. Workers use the same drop-offs (dropOffAt / nearestDropOff).
//  * Risk: a killed carrier drops the load where they fell (ECONOMY.drop); anyone walks onto it to take it, the enemy too, and
//    delivers it to their own stronghold. Drops expire.
//  * One economy (C.1, owner decision): this system is always on. The passive income of strongholds and extractors is lower than a
//    pure-passive game would give (data.js MATCH, STRUCTURES.extractor.income) because gathered ore pays for the rest.
//
// Messages (match -> client, no new client -> match type: gathering uses the C.2 `action` and `cast` messages):
//   ore { k: 'stock', s: [[seamIndex, whole stock], ...] }   changed seam stocks, at most every ECONOMY.sync.stock s
//   ore { k: 'drop', id, x, z, n, until? }                    a load lies there (n ore)
//   ore { k: 'drop', id, n }                                  its amount changed
//   ore { k: 'gone', id, why }                                it was taken, emptied or expired
//   ore { k: 'deliver', id, n }                               own soldier: you delivered n (also the team gets +n flux)
//   ore { k: 'lost', n }                                      own soldier: you died carrying n (it dropped)
// welcome.sys.gathering = { seams: [{ id, x, z, kind, stock }], drops: [{ id, x, z, n }], cap, range }.
// snap.sys.gathering = your carry as a whole number (absent while 0).
// API: match.gathering = { seams, stockOf(id), carryOf(p), full(p), canGather(p) -> null | reason, seamFor(p), drops(),
//   capOf(p), packOf(p), buyPack(p) -> null | reason (message `pack`, at the stronghold services), deliver(p), gather(p) (instant, tests and tools), dropOffs(team), dropOffAt(team, x, z), nearestDropOff(team, x, z),
//   credit(team, n, who, point) (a delivery's bookkeeping: workers call it too), stats }. stats.income = per team { passive,
//   soldier, worker } flux earned (passive before modules and perks), stats.points = deliveries by drop-off kind.

import { ECONOMY as E, ECONOMY_TEXT as T, GATHER_ID, ACTION_LIST, DEPOT, PACKS } from '../economy-data.js';
import { generateSeams, gatherAmount, regrown, stockOf, carrySpeed, isFull, seamNear } from '../economy.js';
import { STRUCTURES } from '../data.js';
import { combineStats } from '../stats.js';

const r1 = (v) => Math.round(v * 10) / 10;
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export default function gathering(match) {
  const stats = {
    gathers: 0, gathered: 0, delivered: 0, deliveries: 0, dropped: 0, lost: 0, recovered: 0, expired: 0, interrupted: 0,
    byTeam: [{ gathered: 0, delivered: 0 }, { gathered: 0, delivered: 0 }],
    bot: { gathers: 0, gathered: 0, delivered: 0, deliveries: 0, lost: 0, packs: 0 },
    packs: 0,
    stolen: 0, // ore picked up by the team that did not gather it (a killed carrier's load)
    // N6d: where the flux came from (passive = structure income after the mode's ratio, before modules and perks) and where ore was delivered.
    income: [0, 1].map(() => ({ passive: 0, soldier: 0, worker: 0 })),
    byKind: {}, // ore soldiers gathered by seam kind
    points: { stronghold: { soldier: 0, worker: 0, n: 0 }, depot: { soldier: 0, worker: 0, n: 0 } },
  };
  const carry = new WeakMap(); // soldier -> { ore, team (of the gatherer, for the steal count) }
  const packs = new WeakMap(); // soldier -> ore pack level (bought; kept through death)
  const packOf = (p) => packs.get(p) ?? 0;
  const capOf = (p) => (packOf(p) ? PACKS[packOf(p) - 1].capacity : E.carry.capacity);
  const seams = generateSeams(match.map, match.terrain).map((s) => ({ ...s, stock: stockOf(s.kind), sent: -1 }));
  match.map.seams = seams.map(({ id, x, z, kind, side, pair }) => ({ id, x, z, kind, side, pair }));
  const drops = new Map(); // id -> { id, x, y, z, n, until, team }
  let nextDrop = 1, syncAt = 0, lastTick = null;

  const live = (p) => !!p && p.alive && p.role === 'soldier' && !!p.pos;
  const st = (p) => { let c = carry.get(p); if (!c) { c = { ore: 0, from: null }; carry.set(p, c); } return c; };
  const oreOf = (p) => carry.get(p)?.ore ?? 0;
  const homeOf = (p) => {
    const s = match.teams[p.team]?.stronghold;
    return s && s.hp > 0 && s.progress >= 1 && match.structures.has(s.id) ? s : null;
  };

  // ---------------------------------------------------------------- drop-offs (the stronghold, finished own depots: N6d)

  const reachOf = (s) => STRUCTURES[s.type].radius + (STRUCTURES[s.type].depot ? DEPOT.deliverRange : E.deliver.range);
  /** The team's drop-off points: its stronghold (if standing) and its finished depots. */
  function dropOffs(team) {
    const out = [];
    const h = homeOf({ team });
    if (h) out.push(h);
    for (const s of match.structures.values()) if (s.team === team && STRUCTURES[s.type].depot && s.progress >= 1 && s.hp > 0) out.push(s);
    return out;
  }
  /** The drop-off of `team` that (x, z) is within delivery range of, or null. */
  function dropOffAt(team, x, z) {
    for (const s of dropOffs(team)) if (Math.hypot(s.x - x, s.z - z) <= reachOf(s)) return s;
    return null;
  }
  /** The nearest drop-off of `team` to (x, z) and its distance to the edge of its delivery range: { s, d } or null. */
  function nearestDropOff(team, x, z) {
    let best = null, bd = Infinity;
    for (const s of dropOffs(team)) {
      const d = Math.hypot(s.x - x, s.z - z) - reachOf(s);
      if (d < bd) { bd = d; best = s; }
    }
    return best ? { s: best, d: Math.max(0, bd), reach: reachOf(best), depot: !!STRUCTURES[best.type].depot } : null;
  }
  /** Books n delivered ore for `team` (who: 'soldier' | 'worker', at: the drop-off structure). The caller pays the flux. */
  function credit(team, n, who, at) {
    stats.income[team][who] += n;
    const k = at && STRUCTURES[at.type]?.depot ? 'depot' : 'stronghold';
    stats.points[k][who] += n; stats.points[k].n++;
  }
  const near = (p, min) => seamNear(match.starfall?.rocks().filter((s) => s.stock >= min) ?? [], p.pos.x, p.pos.z) ?? seamNear(min ? seams.filter((s) => s.stock >= min) : seams, p.pos.x, p.pos.z); // §17.21: a fallen rock counts as a seam
  const seamFor = (p) => (live(p) ? near(p, 1) : null);

  /** Why p cannot gather here now, or null. */
  function canGather(p) {
    if (match.over) return T.over;
    if (!live(p)) return T.far;
    if (isFull(oreOf(p), capOf(p))) return T.full;
    if (!near(p, 0)) return T.far;
    if (!seamFor(p)) return T.empty;
    return null;
  }

  function setOre(p, ore) {
    const c = st(p), wasFull = isFull(c.ore, capOf(p));
    c.ore = Math.max(0, ore);
    if (c.ore <= 0) c.from = null;
    if (wasFull !== isFull(c.ore, capOf(p)) && p.alive) match.refreshStats(p);
  }

  /** The effect of a finished gather cast: takes the ore. Returns an error text or nothing. */
  function gatherNow(p) {
    const err = canGather(p);
    if (err) return err;
    const seam = seamFor(p), c = st(p);
    const n = seam.star ? Math.max(0, Math.min(seam.chunk, seam.stock, capOf(p) - c.ore)) : gatherAmount(seam.kind, seam.stock, c.ore, capOf(p));
    if (n <= 0) return T.empty;
    seam.stock -= n;
    if (c.ore <= 0) c.from = p.team;
    setOre(p, c.ore + n);
    stats.gathers++; stats.gathered += n; stats.byTeam[p.team].gathered += n;
    stats.byKind[seam.kind] = (stats.byKind[seam.kind] ?? 0) + n;
    if (p.bot) { stats.bot.gathers++; stats.bot.gathered += n; }
    return undefined;
  }

  /** Pays the carried ore to the team if p is at its stronghold. Returns the amount paid. */
  function deliver(p) {
    const c = carry.get(p);
    if (!c || c.ore < E.deliver.minCarry || !live(p)) return 0;
    const h = dropOffAt(p.team, p.pos.x, p.pos.z);
    if (!h) return 0;
    const n = Math.floor(c.ore);
    match.teams[p.team].flux += n;
    credit(p.team, n, 'soldier', h);
    stats.delivered += n; stats.deliveries++; stats.byTeam[p.team].delivered += n;
    if (p.bot) { stats.bot.delivered += n; stats.bot.deliveries++; }
    setOre(p, 0);
    p.client?.send({ t: 'ore', k: 'deliver', id: p.id, n });
    return n;
  }

  // ---------------------------------------------------------------- drops

  function dropAt(x, y, z, n, team) {
    if (n < 1) return;
    // Spread a new drop off any lying within the scatter distance, so loads do not stack unseen.
    for (const d of drops.values()) if (Math.hypot(d.x - x, d.z - z) < E.drop.scatter) { x += E.drop.scatter; z += E.drop.scatter * 0.5; }
    while (drops.size >= E.drop.maxLive) removeDrop(drops.keys().next().value, 'expired');
    const d = { id: nextDrop++, x: r1(x), y, z: r1(z), n: Math.floor(n), until: match.time + E.drop.ttl, team };
    drops.set(d.id, d);
    match.broadcast({ t: 'ore', k: 'drop', id: d.id, x: d.x, z: d.z, n: d.n });
  }
  function removeDrop(id, why) {
    if (!drops.delete(id)) return;
    if (why === 'expired') stats.expired++;
    match.broadcast({ t: 'ore', k: 'gone', id, why });
  }
  function dropLoad(p) {
    const c = carry.get(p);
    if (!c || c.ore < 1) { if (c) c.ore = 0; return 0; }
    const n = Math.floor(c.ore);
    dropAt(p.pos.x, p.pos.y ?? match.terrain.heightAt(p.pos.x, p.pos.z), p.pos.z, n, c.from ?? p.team);
    stats.dropped += n; stats.lost += n;
    if (p.bot) stats.bot.lost += n;
    c.ore = 0; c.from = null;
    p.client?.send({ t: 'ore', k: 'lost', n });
    return n;
  }

  function pickups() {
    if (!drops.size) return;
    for (const p of match.players.values()) {
      if (!live(p)) continue;
      for (const d of drops.values()) {
        if (flat(p.pos, d) > E.drop.pickup) continue;
        const c = st(p), room = capOf(p) - c.ore;
        if (room < 1) break;
        const n = Math.min(room, d.n);
        if (c.ore <= 0) c.from = d.team;
        setOre(p, c.ore + n);
        stats.recovered += n;
        if (d.team !== p.team) stats.stolen += n;
        d.n -= n;
        if (d.n < 1) removeDrop(d.id, 'taken'); else match.broadcast({ t: 'ore', k: 'drop', id: d.id, n: d.n });
        p.client?.send({ t: 'note', m: T.picked(n) });
      }
    }
  }

  // ---------------------------------------------------------------- bigger packs

  /** Buys the next ore pack for p, who must be at their stronghold. Returns null or why not. */
  function buyPack(p) {
    if (!live(p) || !match.services?.canUseServices(p)) return T.packAtBase;
    const next = PACKS[packOf(p)];
    if (!next) return T.packMax;
    if (p.credits < next.cost) return T.packPoor(next.cost);
    p.credits -= next.cost;
    packs.set(p, packOf(p) + 1);
    stats.packs++;
    if (p.bot) stats.bot.packs++;
    match.refreshStats(p);
    p.client?.send({ t: 'ore', k: 'pack', id: p.id, level: packOf(p), cap: capOf(p), credits: Math.floor(p.credits) });
    return null;
  }

  // ---------------------------------------------------------------- the action

  if (match.actions?.register) {
    match.actions.register(ACTION_LIST[0], (p) => gatherNow(p));
    match.actions.provide((p) => (canGather(p) === null ? [GATHER_ID] : null));
  }

  match.gathering = {
    seams, stats,
    stockOf: (id) => seams.find((s) => s.id === id)?.stock ?? 0,
    carryOf: oreOf,
    full: (p) => isFull(oreOf(p), capOf(p)),
    capOf, packOf, buyPack,
    canGather, seamFor, deliver, dropOffs, dropOffAt, nearestDropOff, credit,
    drops: () => [...drops.values()],
    /** A load lies at (x, z): anyone walks onto it (a killed worker's ore, systems/workers.js). team = whose ore it is. */
    drop: (x, y, z, n, team) => dropAt(x, y, z, n, team),
    /** Instant gather (tests, tools): the cast's effect without the channel. Null or the reason. */
    gather: (p) => gatherNow(p) ?? null,
    setCarry: (p, ore) => setOre(p, Math.min(capOf(p), ore)),
  };

  return {
    id: 'gathering',
    observe: true, // spectators see it (index.js)

    onSpawn(p) { if (p.role === 'soldier') { const c = st(p); c.ore = 0; c.from = null; } },
    messages: {
      pack(p) {
        const why = match.services?.isOpen(p) ? buyPack(p) : T.packAtBase;
        if (why) p.client?.send({ t: 'err', m: why });
      },
    },

    onLeave(p) { if (carry.has(p)) { if (p.alive && p.pos) dropLoad(p); carry.delete(p); } },

    onKill(victim) { if (carry.has(victim)) dropLoad(victim); },

    tick() {
      const dt = lastTick === null ? 0 : match.time - lastTick;
      lastTick = match.time;
      for (const s of seams) if (s.stock < stockOf(s.kind)) s.stock = regrown(s.kind, s.stock, dt);
      for (const d of [...drops.values()]) if (match.time >= d.until) removeDrop(d.id, 'expired');
      for (const p of match.players.values()) if (carry.get(p)?.ore >= E.deliver.minCarry) deliver(p);
      pickups();
      if (match.time >= syncAt) {
        syncAt = match.time + E.sync.stock;
        const rows = [];
        seams.forEach((s, i) => { const v = Math.round(s.stock); if (v !== s.sent) { s.sent = v; rows.push([i, v]); } });
        if (rows.length) match.broadcast({ t: 'ore', k: 'stock', s: rows });
      }
    },

    // Any damage that lands breaks the channel (the action engine's own break needs a 10 hp hit).
    modifyPlayerDamage(dmg, victim, attacker) {
      if (dmg > 0 && attacker !== victim && match.actions?.casting(victim)?.id === GATHER_ID) {
        match.actions.cancel(victim, 'damage');
        stats.interrupted++;
        if (T.cancelled.damage) victim.client?.send({ t: 'note', m: T.cancelled.damage });
      }
      return dmg;
    },

    playerStats(s, p) {
      const v = carrySpeed(oreOf(p), capOf(p));
      return v < 1 ? combineStats(s, { speed: v }) : s;
    },

    // Bookkeeping only: where the flux came from (passive = structure income before modules and perks multiply on top).
    teamIncome(amount, team, s) {
      if (s && stats.income[team]) stats.income[team].passive += amount;
      return amount;
    },

    canSprint(ok, p) { return ok && !(E.carry.fullNoSprint && isFull(oreOf(p), capOf(p))); },

    welcome(p) {
      return {
        cap: capOf(p), pack: packOf(p), range: E.gather.range,
        seams: seams.map((s) => ({ id: s.id, x: r1(s.x), z: r1(s.z), kind: s.kind, side: s.side, stock: Math.round(s.stock) })),
        drops: [...drops.values()].map((d) => ({ id: d.id, x: d.x, z: d.z, n: d.n })),
      };
    },

    snapshot(p) { const n = Math.round(oreOf(p)); return n > 0 ? n : undefined; },

  };
}
