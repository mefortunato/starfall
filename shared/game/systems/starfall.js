// Starfalls (DESIGN §17.21): seeded meteor showers. Each drops a mirrored pair of rocks that behave like ore seams for Haulers
// (systems/workers.js) and soldiers (systems/gathering.js) and burn out after STARFALL.life s. Both teams are told where and when, so the
// fall is a race and a fight, not a surprise. Numbers: starfall-data.js.
//
// API (match.starfall): rocks() (live ones: { id, star, kind: 'star', x, z, stock, max, chunk, until, side }), rock(id), next (the announced
//   shower or null: { at, middle, spots, pulled: [bool] }), steer(i, x, z) (moves where star i of it comes down: systems/lodestone.js), pick(worker, workers, threatNear) (the rock an idle Hauler should go for, or null), stats.
// Wire: `star` { k: 'warn', at, mid, s: [[x, z]] } | { k: 'move', s: [[x, z]] } (steered) | { k: 'land', r: [[id, x, z, stock, max]], until } | { k: 'stock', s: [[id, stock]] } | { k: 'gone', id };
//   welcome.sys.starfall { r, warn }. No fog: a fall is seen from anywhere.

import { mulberry32 } from '../../terrain.js';
import { SEA_LEVEL } from '../../constants.js';
import { pointAlong } from '../lanes.js';
import { STRUCTURES } from '../data.js';
import { STARFALL as S } from '../starfall-data.js';

const r1 = (v) => Math.round(v * 10) / 10;

export default function starfall(match) {
  const on = match.settings?.starfall !== false;
  const rnd = mulberry32((match.seed ^ S.salt) >>> 0);
  const rocks = new Map();
  let round = 0, nextAt = S.first, next = null, num = 1, syncAt = 0, steerAt = 0;
  const stats = { showers: 0, rocks: 0, mined: 0, expired: 0 };

  /** A walkable, clear spot for team 0's half (the other rock is its reflection), or null. */
  function spot(middle) {
    const [lo, hi] = middle ? [S.middle.from, S.middle.to] : [S.home.from, S.home.to];
    const lanes = match.map.lanes?.paths.filter((p) => p.team === 0) ?? [], b = match.map.bases[0];
    for (let i = 0; i < S.tries; i++) {
      const t = lo + (hi - lo) * rnd(), side = (rnd() - 0.5) * 1.2, pickLane = rnd();
      let x, z;
      if (lanes.length) {
        const q = pointAlong(lanes[Math.floor(pickLane * lanes.length)].pts.slice(1), t);
        x = q.x + q.nx * q.w * side; z = q.z + q.nz * q.w * side;
      } else {
        const a = (pickLane - 0.5) * 1.6, k = 1 - t, c = Math.cos(a), s = Math.sin(a);
        x = (b.x * c - b.z * s) * k; z = (b.x * s + b.z * c) * k;
      }
      if (clear(x, z) && clear(-x, -z)) return { x: r1(x), z: r1(z) };
    }
    return null;
  }
  function clear(x, z) {
    const y = match.terrain.heightAt(x, z);
    if (y < SEA_LEVEL + 0.5 || !match.terrain.walkable(x, z, 3) || match.colliders.pointBlocked(x, y + 1, z)) return false;
    for (const s of match.structures.values()) if (Math.hypot(s.x - x, s.z - z) < S.clear + STRUCTURES[s.type].radius) return false;
    return !(match.gathering?.seams ?? []).some((s) => Math.hypot(s.x - x, s.z - z) < S.clear);
  }

  const rowOf = (r) => [r.id, r.x, r.z, Math.round(r.stock), r.max];
  function announce() {
    const middle = round >= S.homeRounds, at = spot(middle);
    if (!at) { nextAt += S.every; return; }
    next = { at: nextAt, middle, spots: [at, { x: -at.x, z: -at.z }], pulled: [false, false] };
    match.broadcast({ t: 'star', k: 'warn', at: r1(next.at), mid: middle ? 1 : 0, s: next.spots.map((p) => [p.x, p.z]) });
  }
  function land() {
    const max = next.middle ? S.stock.middle : S.stock.home, out = [], shower = next;
    next.spots.forEach((p, i) => {
      const r = { id: `r${num++}`, star: true, kind: 'star', x: p.x, z: p.z, stock: max, max, sent: max, chunk: S.chunk, until: match.time + S.life, side: next.middle || next.pulled[i] ? null : i };
      rocks.set(r.id, r); out.push(r);
    });
    stats.showers++; stats.rocks += out.length;
    match.broadcast({ t: 'star', k: 'land', r: out.map(rowOf), until: r1(match.time + S.life) });
    next = null; round++; nextAt += S.every;
    match.hook('onStarfall', shower, out);
  }

  /** A lodestone drags star i: where it comes down moves to (x, z). Everybody sees the light move (told every S.steerEvery s). */
  function steer(i, x, z) {
    if (!next?.spots[i]) return;
    next.spots[i].x = r1(x); next.spots[i].z = r1(z); next.pulled[i] = true;
    if (match.time < steerAt) return;
    steerAt = match.time + S.steerEvery;
    match.broadcast({ t: 'star', k: 'move', s: next.spots.map((p) => [p.x, p.z]) });
  }

  /** The rock an idle Hauler goes for: in reach, unthreatened, with room beside it. */
  function pick(w, workers, threatNear) {
    if (!rocks.size) return null;
    const A = S.auto;
    let best = null, bs = Infinity;
    for (const r of rocks.values()) {
      if (r.stock < A.minStock || (r.side !== null && r.side !== w.team)) continue;
      const trip = match.gathering?.nearestDropOff?.(w.team, r.x, r.z)?.d ?? Infinity, d = Math.hypot(r.x - w.pos.x, r.z - w.pos.z);
      if (trip > A.maxDist || d / w.def.speed > r.until - match.time) continue;
      let crowd = 0;
      for (const o of workers.values()) if (o !== w && o.team === w.team && o.seamId === r.id) crowd++;
      if (crowd >= A.workers || threatNear(w.team, r.x, r.z, A.safe)) continue;
      const score = d + trip * 0.5 - A.bonus;
      if (score < bs) { bs = score; best = r; }
    }
    return best;
  }

  match.starfall = { on, stats, rocks: () => [...rocks.values()], rock: (id) => rocks.get(id) ?? null, get next() { return next; }, get nextAt() { return next?.at ?? nextAt; }, steer, pick };

  return {
    id: 'starfall',
    observe: true, // spectators see it (index.js)
    tick() {
      if (!on) return;
      const t = match.time;
      if (!next && t >= nextAt - S.warn) announce();
      if (next && t >= next.at) land();
      if (!rocks.size || t < syncAt) return;
      syncAt = t + 1;
      const rows = [];
      for (const r of [...rocks.values()]) {
        if (r.stock < 1 || t >= r.until) {
          if (r.stock >= 1) stats.expired++;
          stats.mined += r.max - Math.max(0, r.stock);
          rocks.delete(r.id);
          match.broadcast({ t: 'star', k: 'gone', id: r.id });
        } else if (Math.round(r.stock) !== r.sent) { r.sent = Math.round(r.stock); rows.push([r.id, r.sent]); }
      }
      if (rows.length) match.broadcast({ t: 'star', k: 'stock', s: rows });
    },
    welcome() {
      return { on, r: [...rocks.values()].map((r) => [...rowOf(r), r1(r.until)]), warn: next && { at: r1(next.at), mid: next.middle ? 1 : 0, s: next.spots.map((p) => [p.x, p.z]) } };
    },
  };
}
