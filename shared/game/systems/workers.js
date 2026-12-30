// Hired workers (N.6b, DESIGN §17.7 proposal item 3): the commander spends flux to hire Haulers at the stronghold; they gather ore
// at the seams (systems/gathering.js owns the seams and their stock), carry it home and pay the team's flux. A worker is a match
// entity 'h<n>' (match.addEntity: shots, splash, turrets and bots treat it as an enemy of the other team), so enemy soldiers and
// the Vey can kill it; a hit sends it running to the stronghold (the flee reflex). Numbers: ../workers-data.js. Build and repair
// (N6c) work the construction sites of systems/construction.js and damaged structures. Deterministic: no Math.random (the only roll is
// the seeded spawn jitter).
//
// States (workers-data.js WORKER_STATES): idle, goto, gather, deliver, flee, build, repair. Orders (the commander's, WORKER_ORDERS):
//   auto (none)  idle workers gather by themselves: the nearest seam of the own side that is safe and has stock, carry it home
//   gather seam  work that seam (any seam, guarded ones included) and deliver, over and over
//   goto x z     walk there and hold
//   return       walk home, deliver, hold
//   hold         stand still (no auto-gather); the flee reflex still works
//   follow pid   walk behind one of the team's soldiers; hold when it dies
//   build sid    (N6c; `repair` is the same order) walk to that own structure and work on it: build it while it is a site, repair it while it is
//                damaged; the order ends (auto again) when there is nothing left to do. Idle workers on auto help the nearest own site that
//                needs builders by themselves, before they gather (CONSTRUCTION.auto), and repair badly damaged structures.
//
// API (match.workers): hire(team, kind?) → { worker } | { error }, order(team, ids|null, order) → { n } | { error },
//   list(), of(team), count(team), byId(id), byNum(n), kill(w, killer?), cost(team), cap, on, stats.
// Wire (docs/ARCHITECTURE.md): client → match `hire`, `wcmd`; match → client `wk` (add, del, hp, team); welcome.sys.workers and
// snap.sys.workers { w: own rows, e: enemy rows } with rows [num, x, z, state] only (hp and the team's count come as `wk` events).
// Fog (B.1): an enemy worker is in a client's data only while that client's team sees it (match.vision.canSee).

import { mulberry32 } from '../../terrain.js';
import { cliffStop } from '../physics.js';
import { walkableLine } from '../lanes.js';
import { knows } from '../ai-vision.js';
import { STRUCTURES, MATCH } from '../data.js';
import { ECONOMY as E, DEPOT } from '../economy-data.js';
import { CONSTRUCTION as CN, CONSTRUCTION_TEXT as CT } from '../construction-data.js';
import { edgeDist, standPoint } from '../construction.js';
import {
  WORKERS, WORKER_KINDS, DEFAULT_KIND, WORKER_SYSTEM as S, WORKER_TEXT as T, WORKER_ORDERS, WORKERS_DEFAULT, WS,
} from '../workers-data.js';

const r1 = (v) => Math.round(v * 10) / 10;
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const angleDiff = (a, b) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; else if (d < -Math.PI) d += Math.PI * 2; return d; };

export default function workers(match) {
  const rnd = mulberry32((match.seed ^ 0x0b0c3a) >>> 0);
  const g = () => match.gathering;
  const on = (match.settings?.workers ?? WORKERS_DEFAULT) !== false;
  const byId = new Map();            // 'h<n>' -> worker
  const readyAt = [0, 0];            // team -> match time the next hire may happen
  const lastLoss = [-1e9, -1e9];     // team -> time a worker was last killed (the AI waits before re-hiring)
  const teamSent = [{ n: -1 }, { n: -1 }];
  const stats = {
    on, hired: 0, killed: 0, fled: 0, orders: 0, gathers: 0, gathered: 0, delivered: 0, deliveries: 0, lostOre: 0, refused: 0, alienHits: 0, depot: 0,
    byTeam: [0, 1].map(() => ({ hired: 0, killed: 0, gathered: 0, delivered: 0, deliveries: 0, depot: 0 })),
  };
  let cache = [], dirty = false, nextNum = 1, contactAt = 0, rowsKey = -1, rowsCache = null;
  const alienBite = new WeakMap();

  const list = () => { if (dirty) { cache = [...byId.values()]; dirty = false; } return cache; };
  const of = (team) => list().filter((w) => w.team === team);
  const count = (team) => { let n = 0; for (const w of byId.values()) if (w.team === team) n++; return n; };
  const ground = (x, z) => match.terrain.heightAt(x, z);
  const homeOf = (team) => {
    const s = match.teams[team]?.stronghold;
    return s && s.hp > 0 && s.progress >= 1 && match.structures.has(s.id) ? s : null;
  };
  const commanderOf = (team) => { const id = match.teams[team]?.commander; return id === null || id === undefined ? null : match.players.get(id) ?? null; };
  const seamById = (id) => g()?.seams.find((s) => s.id === id) ?? match.starfall?.rock(id) ?? null;
  const capOf = (team) => match.reduce('workerCap', S.cap, team);
  // §17.21: research changes what a hauler carries and how fast it walks.
  let kit = { at: -1, of: [null, null] };
  function kitOf(team) {
    if (kit.at !== match.time) kit = { at: match.time, of: [null, null] };
    return (kit.of[team] ??= match.reduce('workerStats', { carry: 0, speed: 1 }, team));
  }
  const carryOf = (w) => w.def.carry + kitOf(w.team).carry;
  const cost = (team, kind = DEFAULT_KIND) => WORKERS[kind]?.cost ?? 0;

  // ---------------------------------------------------------------- spawning, hiring and dying

  function place(w, x, z) {
    const pos = w.pos, max = match.map.radius - S.arenaMargin, rr = x * x + z * z;
    if (rr > max * max) { const k = max / Math.sqrt(rr); x *= k; z *= k; }
    pos.x = x; pos.z = z; pos.y = ground(x, z);
    match.colliders.resolve(pos, w.body, x, z);
    w.vel.x = w.vel.z = 0;
  }

  function teamInfo(team) { return { t: 'wk', k: 'team', n: count(team), cap: capOf(team), cost: cost(team), at: r1(readyAt[team]) }; }
  function sendTeam(team, force = false) {
    const n = count(team), key = `${n}|${capOf(team)}|${Math.round(readyAt[team] * 10)}`;
    if (!force && teamSent[team].key === key) return;
    teamSent[team].key = key;
    match.toTeam(team, teamInfo(team));
  }

  /** Hires a worker for `team` at its stronghold: { worker } or { error }. Spends the flux. */
  function hire(team, kind = DEFAULT_KIND) {
    const def = WORKERS[kind];
    if (!on || !def) return { error: T.off };
    if (match.over) return { error: T.off };
    const home = homeOf(team);
    if (!home) return { error: T.noBase };
    if (count(team) >= capOf(team)) return { error: T.cap(capOf(team)) };
    if (match.time < readyAt[team]) return { error: T.wait };
    const price = cost(team, kind), t = match.teams[team];
    if (t.flux < price) return { error: T.poor(price) };
    t.flux -= price;
    readyAt[team] = match.time + S.hireCooldown;
    const num = nextNum++, now = match.time;
    const w = {
      id: `h${num}`, num, team, kind: 'worker', worker: true, type: kind, def, targetable: true,
      pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, yaw: 0,
      radius: def.radius, height: def.height, body: { radius: def.radius, height: def.height, step: def.step },
      hp: def.hp, maxHp: def.hp, defense: def.defense,
      state: WS.IDLE, order: null, ore: 0, seamId: null, siteId: null, castEnd: 0,
      thinkAt: now + (num % 7) * 0.04, moving: false, wx: 0, wz: 0, speedMul: 1,
      fleeUntil: 0, hurtUntil: 0, hpSentAt: 0, hpSent: 100, stuckT: 0, lpx: 0, lpz: 0, sidestep: 0, hurtAt: -99,
      damage(dmg, attacker, weapon) { hurt(w, dmg, attacker, weapon); },
    };
    const toward = Math.atan2(-home.x, -home.z); // yaw of the way to the map's centre (forward = -sin, -cos)
    const a = toward + ((num % 5) - 2) * 0.45 + (rnd() - 0.5) * 0.2, r = STRUCTURES[home.type].radius + S.spawnOffset;
    place(w, home.x - Math.sin(a) * r, home.z - Math.cos(a) * r);
    w.yaw = Math.atan2(-(w.pos.x - home.x), -(w.pos.z - home.z));
    w.lpx = w.pos.x; w.lpz = w.pos.z;
    match.addEntity(w);
    byId.set(w.id, w);
    dirty = true; rowsCache = null;
    stats.hired++; stats.byTeam[team].hired++;
    match.toTeam(team, { t: 'wk', k: 'add', id: w.id, x: r1(w.pos.x), z: r1(w.pos.z), hp: 100 });
    sendTeam(team, true);
    return { worker: w };
  }

  function drop(w) {
    if (!w.alive) return false;
    match.removeEntity(w);
    byId.delete(w.id);
    dirty = true; rowsCache = null;
    return true;
  }

  /** A worker was killed: its load drops where it fell, the team is told, a small reward to the soldier who did it. */
  function kill(w, killer = null) {
    if (!drop(w)) return;
    w.hp = 0;
    stats.killed++; stats.byTeam[w.team].killed++;
    lastLoss[w.team] = match.time;
    if (w.ore >= 1) {
      stats.lostOre += Math.floor(w.ore);
      g()?.drop?.(w.pos.x, w.pos.y, w.pos.z, w.ore, w.team);
      w.ore = 0;
    }
    const q = killer && killer.role === 'soldier' && killer.arsenal && killer.team !== w.team ? killer : null;
    if (q) q.credits = Math.min(MATCH.maxCredits, q.credits + S.killCredits);
    const { x, z } = w.pos;
    match.broadcast({ t: 'wk', k: 'del', id: w.id, why: 'killed', by: q?.id ?? null, x: r1(x), z: r1(z) },
      (p) => p.team === w.team || (match.vision ? match.vision.canSee(p.team, w) : true));
    const cmd = commanderOf(w.team);
    cmd?.client?.send({ t: 'alert', m: T.lost(w.def.name), x: r1(x), z: r1(z) });
    sendTeam(w.team, true);
    match.hook('onWorkerKilled', w, q, q?.team ?? killer?.team ?? null);
  }

  function hurt(w, dmg, attacker) {
    if (!w.alive || match.over || !(dmg > 0)) return;
    const t = match.time;
    w.hp -= dmg;
    w.hurtUntil = t + S.hurtAnim;
    w.hurtAt = t;
    if (w.hp <= 0) { kill(w, attacker?.role === 'soldier' ? attacker : null); return; }
    // The flee reflex: any hit from an enemy sends it home.
    if (w.state !== WS.FLEE) { stats.fled++; w.fleeUntil = t + Math.max(S.flee.minTime, S.flee.calm); } else w.fleeUntil = Math.max(w.fleeUntil, t + S.flee.calm);
    w.state = WS.FLEE;
    w.castEnd = 0;
    w.thinkAt = t;
  }

  // ---------------------------------------------------------------- perception

  /** Is an enemy soldier or Vey within r of (x, z)? (The workers sense true positions: a reflex, not the commander's intel.) */
  function threatNear(team, x, z, r) {
    const r2 = r * r;
    for (const q of match.players.values()) {
      if (!q.alive || q.role !== 'soldier' || q.team === team || !q.pos) continue;
      const dx = q.pos.x - x, dz = q.pos.z - z;
      if (dx * dx + dz * dz <= r2) return true;
    }
    for (const a of match.aliens?.list?.() ?? []) {
      if (!a.alive || a.dormant || a.targetable === false || a.def?.speed <= 0) continue;
      const dx = a.pos.x - x, dz = a.pos.z - z;
      if (dx * dx + dz * dz <= r2) return true;
    }
    return false;
  }

  /** The seam an idle worker picks: own side, safe kind, stock, nothing hostile near, not crowded; nearest (stock breaks ties). */
  function pickSeam(w) {
    const gs = g();
    if (!gs) return null;
    const home = homeOf(w.team), A = S.auto;
    if (!home) return null;
    let best = null, bs = Infinity;
    const star = match.starfall?.pick(w, byId, threatNear); // §17.21: a fallen rock in reach goes first
    if (star) return star;
    for (const s of gs.seams) {
      if (!knows(match, w.team, 'seam', s.id) || s.side !== w.team || !A.kinds.includes(s.kind) || s.stock < A.minStock) continue;
      const drop = g().nearestDropOff?.(w.team, s.x, s.z);
      const trip = drop ? drop.d : flat(s, home); // N6d: the walk with the load (a depot near the seam shortens it)
      if (trip > A.maxDist) continue;
      let crowd = 0;
      for (const o of byId.values()) if (o !== w && o.team === w.team && o.seamId === s.id && (o.state === WS.GATHER || o.state === WS.GOTO)) crowd++;
      if (crowd >= S.seamQueue - 1) continue;
      if (threatNear(w.team, s.x, s.z, A.safe)) continue;
      const score = flat(s, w.pos) + trip * A.tripWeight - s.stock * 0.03;
      if (score < bs) { bs = score; best = s; }
    }
    return best;
  }

  // ---------------------------------------------------------------- sites (N6c)

  /** Workers (other than w) busy on structure id. */
  function crowdAt(w, id) {
    let n = 0;
    for (const o of byId.values()) if (o !== w && o.team === w.team && o.siteId === id && (o.state === WS.BUILD || o.state === WS.REPAIR || o.state === WS.GOTO)) n++;
    return n;
  }

  /** The own site an idle worker helps by itself: nearest with room for a builder and nothing hostile near. */
  function pickSite(w) {
    const cs = match.construction;
    if (!cs) return null;
    const A = CN.auto;
    let best = null, bs = Infinity;
    for (const s of cs.openSites(w.team)) {
      const d = flat(s, w.pos);
      if (d > A.maxDist) continue;
      const crowd = crowdAt(w, s.id);
      if (crowd >= A.maxBuilders) continue;
      if (threatNear(w.team, s.x, s.z, A.safe)) continue;
      const score = d + crowd * 30;
      if (score < bs) { bs = score; best = s; }
    }
    return best;
  }

  /** A badly damaged finished structure of the team that nobody is repairing (auto-repair). */
  function pickRepair(w) {
    const A = CN.auto;
    if (!A.repair || !match.construction) return null;
    let best = null, bs = Infinity;
    for (const s of match.structures.values()) {
      if (s.team !== w.team || s.progress < 1 || s.hp >= s.maxHp * A.repairBelow || s.hp <= 0) continue;
      const d = flat(s, w.pos);
      if (d > A.maxDist || crowdAt(w, s.id) >= A.repairWorkers) continue;
      if (threatNear(w.team, s.x, s.z, A.safe)) continue;
      if (d < bs) { bs = d; best = s; }
    }
    return best;
  }

  /** Walks to structure s and works on it (build while a site, repair while damaged). True once it stands within reach (state set). */
  function workOn(w, s) {
    const state = s.progress < 1 ? WS.BUILD : WS.REPAIR;
    w.siteId = s.id;
    if (edgeDist(s, w.pos.x, w.pos.z) <= CN.range - 1) {
      stop(w, state);
      w.yaw = Math.atan2(-(s.x - w.pos.x), -(s.z - w.pos.z));
      return true;
    }
    const p = standPoint(s, w.pos.x, w.pos.z);
    go(w, p.x, p.z, WS.GOTO);
    return false;
  }

  /** Idle worker on auto: help a site (deliver the ore first), else repair. True when it took a job. */
  function autoHelp(w, home, prevSite) {
    if (w.state === WS.GATHER && match.time < w.castEnd) return false;
    // A repair it has started goes on until the structure is whole (the pick only starts one below CONSTRUCTION.auto.repairBelow).
    const cur = w.state === WS.REPAIR && prevSite ? match.structures.get(prevSite) : null;
    const keep = cur && cur.team === w.team && cur.progress >= 1 && cur.hp > 0 && cur.hp < cur.maxHp - 0.5 && CN.auto.repair ? cur : null;
    const s = pickSite(w) ?? keep ?? pickRepair(w);
    if (!s) return false;
    if (w.ore >= 1) { w.seamId = null; goDrop(w, home); return true; }
    workOn(w, s);
    return true;
  }

  // ---------------------------------------------------------------- brain

  /** Sets the waypoint towards (tx, tz): far away a worker follows a nav flow field (shared by goal), near it steers straight. */
  function steer(w, tx, tz) {
    w.wx = tx; w.wz = tz;
    const nav = match.nav;
    if (!nav) return;
    const dx = tx - w.pos.x, dz = tz - w.pos.z;
    // Near the goal a worker steers straight, unless a lane map's cliff stands between (then the flow field leads round it).
    if (dx * dx + dz * dz <= S.directRange * S.directRange && walkableLine(match.terrain, w.pos.x, w.pos.z, tx, tz, S.lineStep)) return;
    const s = S.navSnap;
    let goal = { kind: 'point', x: Math.round(tx / s) * s, z: Math.round(tz / s) * s };
    // Lane maps: a grid goal up on the highland could be moved to ground on the wrong side of a cliff; use the real point.
    const t = match.terrain;
    if (t.lanes && !t.walkable(goal.x, goal.z, 0)) goal = { kind: 'point', x: tx, z: tz };
    const f = nav.fieldBudgeted(w.team, goal, match.time);
    if (!f) return;
    const nx = nav.next(f, w.pos.x, w.pos.z);
    if (nx) { w.wx = nx.x; w.wz = nx.z; }
  }

  function go(w, x, z, state, speedMul = 1) {
    w.state = state;
    w.moving = true;
    w.speedMul = speedMul;
    steer(w, x, z);
  }
  function stop(w, state = WS.IDLE) { w.state = state; w.moving = false; w.speedMul = 1; }

  const homeRange = (w, home) => flat(w.pos, home) - STRUCTURES[home.type].radius;
  const inHome = (w, home) => homeRange(w, home) <= E.deliver.range;
  /** A point just outside the stronghold on the worker's side. */
  function homePoint(w, home) {
    const dx = w.pos.x - home.x, dz = w.pos.z - home.z, l = Math.hypot(dx, dz) || 1;
    const r = STRUCTURES[home.type].radius + S.homeOffset;
    return { x: home.x + dx / l * r, z: home.z + dz / l * r };
  }
  function goHome(w, home, state, speedMul = 1) {
    if (inHome(w, home)) { stop(w, state === WS.FLEE ? WS.FLEE : WS.IDLE); return true; }
    const p = homePoint(w, home);
    go(w, p.x, p.z, state, speedMul);
    return false;
  }

  /** N6d: walks the load to the nearest drop-off (the stronghold or a finished own depot). True when it is already in range. */
  function goDrop(w, home) {
    const gs = g();
    if (gs?.dropOffAt?.(w.team, w.pos.x, w.pos.z)) { stop(w, WS.IDLE); return true; }
    const n = gs?.nearestDropOff?.(w.team, w.pos.x, w.pos.z);
    if (!n || n.s === home || !n.depot) return goHome(w, home, WS.DELIVER);
    const s = n.s, dx = w.pos.x - s.x, dz = w.pos.z - s.z, l = Math.hypot(dx, dz) || 1;
    const r = STRUCTURES[s.type].radius + DEPOT.deliverRange * 0.5;
    go(w, s.x + dx / l * r, s.z + dz / l * r, WS.DELIVER);
    return false;
  }

  /** Pays the carried ore to the team when the worker is at a drop-off (the stronghold, or a depot: N6d). */
  function payIfHome(w) {
    if (w.ore < E.deliver.minCarry) return 0;
    const gs = g(), home = homeOf(w.team);
    const at = gs?.dropOffAt ? gs.dropOffAt(w.team, w.pos.x, w.pos.z) : (home && inHome(w, home) ? home : null);
    if (!at) return 0;
    const n = Math.floor(w.ore);
    match.teams[w.team].flux += n;
    gs?.credit?.(w.team, n, 'worker', at);
    if (STRUCTURES[at.type]?.depot) { stats.depot += n; stats.byTeam[w.team].depot += n; }
    stats.delivered += n; stats.deliveries++;
    stats.byTeam[w.team].delivered += n; stats.byTeam[w.team].deliveries++;
    w.ore = 0;
    return n;
  }

  function finishGather(w, seam) {
    const n = Math.max(0, Math.min(seam.chunk ?? E.kinds[seam.kind].chunk, seam.stock, carryOf(w) - w.ore));
    if (n <= 0) return;
    seam.stock -= n;
    w.ore += n;
    stats.gathers++; stats.gathered += n; stats.byTeam[w.team].gathered += n;
  }

  /** The gather / deliver loop shared by auto-gather and the gather order. `fixed` = the ordered seam, else null. */
  function gatherLoop(w, home, fixed) {
    const t = match.time, def = w.def;
    let seam = fixed ?? (w.seamId ? seamById(w.seamId) : null);
    if (w.state === WS.GATHER) {
      if (!seam || seam.stock < 1 || flat(w.pos, seam) > def.gatherRange + 1) stop(w);
      else if (t < w.castEnd) return;
      else { finishGather(w, seam); stop(w); }
    }
    if (w.ore >= carryOf(w) - 0.5) { goDrop(w, home); w.seamId = null; return; }
    if (!fixed) {
      if (!seam || seam.stock < S.auto.minStock * 0.5 || (!seam.star && w.ore < 1 && match.starfall?.pick(w, byId, threatNear)) || threatNear(w.team, seam.x, seam.z, S.auto.safe)) seam = pickSeam(w);
      w.seamId = seam?.id ?? null;
    } else w.seamId = fixed.id;
    if (!seam || seam.stock < 1) {
      if (w.ore >= 1) { goDrop(w, home); return; }
      stop(w);
      w.thinkAt = t + S.auto.recheck;
      return;
    }
    if (flat(w.pos, seam) > def.gatherRange) { go(w, seam.x, seam.z, WS.GOTO); return; }
    stop(w, WS.GATHER);
    w.castEnd = t + def.gatherCast;
    w.yaw = Math.atan2(-(seam.x - w.pos.x), -(seam.z - w.pos.z));
  }

  function think(w) {
    const t = match.time, o = w.order, pos = w.pos;
    w.thinkAt = t + S.thinkEvery;
    const home = homeOf(w.team);
    if (!home) { stop(w); return; }
    // Stuck while walking: re-plan, then sidestep.
    const mx = pos.x - w.lpx, mz = pos.z - w.lpz;
    w.lpx = pos.x; w.lpz = pos.z;
    if (w.moving && mx * mx + mz * mz < (w.def.speed * S.thinkEvery * 0.1) ** 2) w.stuckT += S.thinkEvery; else w.stuckT = 0;
    if (w.stuckT >= S.stuckTime) { w.stuckT = 0; w.sidestep = (t + 1.2) * (w.num % 2 ? 1 : -1); }

    const prevSite = w.siteId;
    w.siteId = null; // set again by workOn while it builds or repairs
    if (w.state === WS.FLEE) { // runs all the way home, then waits there until it has been left alone for a while
      if (!inHome(w, home) || t < w.fleeUntil || threatNear(w.team, pos.x, pos.z, S.flee.safe)) { goHome(w, home, WS.FLEE, S.flee.speedMul); return; }
      stop(w);
    }
    if (o) {
      switch (o.k) {
        case 'hold': stop(w); return;
        case 'goto':
          if (Math.hypot(o.x - pos.x, o.z - pos.z) <= S.arrive) { w.order = { k: 'hold' }; stop(w); } else go(w, o.x, o.z, WS.GOTO);
          return;
        case 'return':
          if (w.ore < 1 && inHome(w, home)) { w.order = { k: 'hold' }; stop(w); } else goHome(w, home, WS.DELIVER);
          return;
        case 'follow': {
          const q = match.players.get(o.pid);
          if (!q || !q.alive || q.role !== 'soldier' || q.team !== w.team || !q.pos) { w.order = { k: 'hold' }; stop(w); return; }
          const d = flat(pos, q.pos);
          if (d > S.followDist + 1.5) go(w, q.pos.x, q.pos.z, WS.GOTO, d > S.followCatchUpDist ? S.followCatchUp : 1); else stop(w);
          return;
        }
        case 'gather': {
          const seam = seamById(o.seam);
          if (!seam) { w.order = null; stop(w); return; }
          gatherLoop(w, home, seam);
          return;
        }
        case 'build': {
          const s = match.structures.get(o.sid);
          const todo = s && s.team === w.team && (s.progress < 1 ? match.construction?.site(s.id) : s.hp < s.maxHp - 0.5);
          if (!todo) { w.order = null; stop(w); w.thinkAt = t; return; } // done (or gone): back to auto at once
          workOn(w, s);
          return;
        }
        default: break;
      }
    }
    if (autoHelp(w, home, prevSite)) return;
    gatherLoop(w, home, null);
  }

  /** One tick of movement towards the waypoint (same smoothing as the pets). */
  function move(w, dt) {
    const def = w.def, vel = w.vel, pos = w.pos;
    let wx = 0, wz = 0;
    if (w.moving) {
      let tx = w.wx, tz = w.wz;
      const dx0 = tx - pos.x, dz0 = tz - pos.z, d0 = Math.hypot(dx0, dz0);
      if (w.sidestep && match.time < Math.abs(w.sidestep) && d0 > 0.1) { // a stuck worker slides sideways for a moment
        const s = Math.sign(w.sidestep);
        tx += (-dz0 / d0) * s * 6; tz += (dx0 / d0) * s * 6;
      }
      const dx = tx - pos.x, dz = tz - pos.z, d = Math.hypot(dx, dz);
      if (d > 0.6) { wx = dx / d; wz = dz / d; }
    }
    const sp = def.speed * w.speedMul * kitOf(w.team).speed, k = 1 - Math.exp(-S.accel * dt);
    vel.x += (wx * sp - vel.x) * k;
    vel.z += (wz * sp - vel.z) * k;
    const v2 = vel.x * vel.x + vel.z * vel.z;
    const px = pos.x, pz = pos.z;
    if (v2 > 0.0025) {
      pos.x += vel.x * dt; pos.z += vel.z * dt;
      const max = match.map.radius - S.arenaMargin, rr = pos.x * pos.x + pos.z * pos.z;
      if (rr > max * max) { const s = max / Math.sqrt(rr); pos.x *= s; pos.z *= s; }
      cliffStop(pos, vel, px, pz, match.terrain); // lane maps: not up the cliffs
    }
    pos.y = ground(pos.x, pos.z);
    if (v2 > 0.0025 && match.colliders.resolve(pos, w.body, px, pz)) pos.y = ground(pos.x, pos.z);
    if (v2 > 1) w.yaw += angleDiff(w.yaw, Math.atan2(-vel.x, -vel.z)) * Math.min(1, S.turn * dt);
  }

  /** Aliens in reach of a worker hit it (a melee alien at its feet, a spitter at range with no other target). */
  function contact() {
    const t = match.time, A = S.alien;
    const aliens = match.aliens?.list?.();
    if (!aliens?.length || !byId.size) return;
    for (const w of list()) {
      if (!w.alive) continue;
      for (const a of aliens) {
        if (!a.alive || a.dormant || !a.ai || a.ai.state === 'return' || a.def.speed <= 0) continue;
        const dx = a.pos.x - w.pos.x, dz = a.pos.z - w.pos.z;
        if (dx * dx + dz * dz > 40 * 40) continue;
        if (t < (alienBite.get(a) ?? 0)) continue;
        const edge = Math.hypot(dx, dz) - a.radius - w.radius, def = a.def;
        let dmg = 0, cd = 0;
        if (def.melee && edge <= def.melee.range + A.reach) { dmg = def.melee.dmg; cd = def.melee.cooldown; }
        else if (def.spit && !a.ai.tp && !a.ai.ts && !a.ai.te && edge <= Math.min(def.spit.range, A.spitRange)
          && match.los([a.pos.x, a.pos.y + a.height * 0.8, a.pos.z], [w.pos.x, w.pos.y + w.height * 0.6, w.pos.z])) { dmg = def.spit.dmg; cd = def.spit.cooldown; }
        if (!dmg) continue;
        alienBite.set(a, t + cd * (0.9 + rnd() * 0.2));
        a.attackUntil = t + 0.35;
        stats.alienHits++;
        match.damageEntity(w, dmg * (a.scale ?? 1) * A.dmgMul, a, a);
        if (!w.alive) break;
      }
    }
  }

  // ---------------------------------------------------------------- orders

  /**
   * The commander's order for some of the team's workers (ids = worker numbers or ids, null = all). order = { k, seam? | x, z? | pid? }.
   * Returns { n } (workers ordered) or { error }.
   */
  function order(team, ids, ord) {
    if (!on) return { error: T.off };
    if (!ord || !WORKER_ORDERS.includes(ord.k)) return { error: T.unknown };
    const mine = of(team);
    const pick = ids === null || ids === undefined ? mine
      : mine.filter((w) => ids.some((i) => i === w.num || i === w.id));
    if (!pick.length) return { error: T.none };
    let rec;
    switch (ord.k) {
      case 'auto': rec = null; break;
      case 'hold': rec = { k: 'hold' }; break;
      case 'return': rec = { k: 'return' }; break;
      case 'gather': {
        const s = typeof ord.seam === 'string' ? seamById(ord.seam) : null;
        if (!s) return { error: T.noSeam };
        rec = { k: 'gather', seam: s.id };
        break;
      }
      case 'goto': {
        const x = Number(ord.x), z = Number(ord.z), max = match.map.radius - S.arenaMargin;
        if (!Number.isFinite(x) || !Number.isFinite(z)) return { error: T.unknown };
        const l = Math.hypot(x, z), k = l > max ? max / l : 1;
        rec = { k: 'goto', x: x * k, z: z * k };
        break;
      }
      case 'follow': {
        const q = match.players.get(Number(ord.pid));
        if (!q || !q.alive || q.role !== 'soldier' || q.team !== team) return { error: T.noSoldier };
        rec = { k: 'follow', pid: q.id };
        break;
      }
      case 'build': case 'repair': { // N6c: one order for both (a site is built, a damaged structure repaired)
        const s = match.structures.get(Number(ord.sid));
        if (!s || s.team !== team || s.hp <= 0) return { error: T.noSite };
        if (s.progress < 1 ? !match.construction?.site(s.id) : s.hp >= s.maxHp - 0.5) return { error: s.progress < 1 ? T.noSite : CT.noRepair };
        rec = { k: 'build', sid: s.id };
        break;
      }
      default: return { error: T.unknown };
    }
    for (const w of pick) {
      w.order = rec ? { ...rec } : null;
      w.seamId = null;
      if (w.state === WS.GATHER || w.state === WS.BUILD || w.state === WS.REPAIR) stop(w);
      w.thinkAt = match.time;
    }
    stats.orders++;
    return { n: pick.length };
  }

  // ---------------------------------------------------------------- bots see enemy workers like decoys

  const ab = match.abilities;
  if (ab?.decoys && !ab.decoys.withWorkers) {
    const orig = ab.decoys;
    ab.decoys = () => [...orig(), ...list().map((e) => ({ id: e.id, team: e.team, x: e.pos.x, y: e.pos.y, z: e.pos.z }))];
    ab.decoys.withPets = orig.withPets;
    ab.decoys.withWorkers = true;
  }

  match.workers = {
    on, hire, order, list, of, count, cost, cap: S.cap, stats,
    byId: (id) => byId.get(id) ?? null,
    byNum: (n) => byId.get(`h${n}`) ?? null,
    kill: (w, killer = null) => kill(w, killer),
    capOf,
    lastLoss: (team) => lastLoss[team],
    readyAt: (team) => readyAt[team],
  };

  // ---------------------------------------------------------------- wire

  /** Rows [num, x, z, state] of every living worker, built once per tick: { team: [rows], list: [[worker, row]] }. */
  function rows() {
    const key = match.tickCount ?? 0;
    if (rowsCache && rowsKey === key) return rowsCache;
    const out = { 0: [], 1: [] };
    for (const w of list()) out[w.team].push([w, [w.num, r1(w.pos.x), r1(w.pos.z), w.state]]);
    rowsKey = key; rowsCache = out;
    return out;
  }

  /** The data for client p: { w: own team rows, e: enemy rows the team sees (soldiers: within range) }. */
  function dataFor(p) {
    if (!byId.size) return undefined;
    const all = rows(), team = p.team;
    if (p.role === 'spectator') return { w: all[0].map(([, r]) => r), e: all[1].map(([, r]) => r) }; // a spectator: w is team 0, e team 1
    const w = all[team]?.map(([, r]) => r) ?? [];
    const e = [];
    const soldier = p.role === 'soldier' && p.pos ? match.viewPos(p) : null;
    const R2 = S.snapshotRange * S.snapshotRange;
    for (const [q, r] of all[1 - team] ?? []) {
      if (soldier && (q.pos.x - soldier.x) ** 2 + (q.pos.z - soldier.z) ** 2 > R2) continue;
      if (match.vision && !match.vision.canSee(team, q)) continue;
      e.push(r);
    }
    return w.length || e.length ? { w, e } : undefined;
  }

  // ---------------------------------------------------------------- hooks

  return {
    id: 'workers',
    observe: true, // spectators see it (index.js)

    tick(dt) {
      if (match.over || !byId.size) { if (on) { sendTeam(0); sendTeam(1); } return; }
      const t = match.time;
      for (const w of list()) {
        if (!w.alive) continue;
        if (t >= w.thinkAt) think(w);
        move(w, dt);
        if (w.ore >= E.deliver.minCarry) payIfHome(w);
        if (t >= w.hpSentAt && w.hp < w.maxHp) {
          const pct = Math.max(1, Math.round(w.hp / w.maxHp * 100));
          if (pct !== w.hpSent) { w.hpSent = pct; w.hpSentAt = t + S.hpEvery; match.toTeam(w.team, { t: 'wk', k: 'hp', id: w.id, hp: pct }); }
        }
      }
      if (t >= contactAt) { contactAt = t + S.alien.contactEvery; contact(); }
      sendTeam(0); sendTeam(1);
    },

    onFinish() { /* workers stay where they are; the match is over */ },

    messages: {
      hire(p, msg) {
        if (p.role !== 'commander') return;
        const r = hire(p.team, typeof msg.kind === 'string' ? msg.kind : DEFAULT_KIND);
        if (r.error) { stats.refused++; p.client?.send({ t: 'err', m: r.error }); }
      },
      wcmd(p, msg) {
        if (p.role !== 'commander') return;
        const ids = Array.isArray(msg.ids) ? msg.ids.slice(0, S.cap * 2).map((i) => (typeof i === 'string' ? i : Number(i))) : null;
        const r = order(p.team, ids, { k: msg.k, seam: msg.seam, x: msg.x, z: msg.z, pid: msg.pid, sid: msg.sid });
        if (r.error) p.client?.send({ t: 'err', m: r.error });
      },
    },

    welcome(p) {
      if (!on) return { on: false };
      if (p.role === 'spectator') return { on, cap: 0, cost: 0, kind: DEFAULT_KIND, n: 0, at: 0, ...dataFor(p) };
      const d = { on, cap: capOf(p.team), cost: cost(p.team), kind: DEFAULT_KIND, n: count(p.team), at: r1(readyAt[p.team]) };
      const data = dataFor(p);
      if (data) {
        d.w = data.w; d.e = data.e;
        d.hp = of(p.team).map((w) => [w.num, Math.max(1, Math.round(w.hp / w.maxHp * 100))]);
      }
      return d;
    },

    snapshot(p) { return p ? dataFor(p) : undefined; },
  };
}
