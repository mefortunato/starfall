// Navigation for bots: a coarse grid over the arena and Dijkstra flow fields towards goals.
//
// Every cell has a terrain cost (slopes and acid wading cost more). Structures add cost
// rather than blocking: an enemy wall is a moderate detour cost (bots will blast through
// it if going round is far), a friendly one is a big cost (go round, you can't break it).
// So a commander's walls really do steer the enemy's bots into turret fire, and a fully
// walled base makes attackers chew through the walls.

import { SEA_LEVEL } from '../constants.js';
import { STRUCTURES, footprintCircles } from './data.js';
import { NAV } from './nav-data.js';
import { LANES } from './lanes-data.js';

const CELL = 5;
const NEIGHBOURS = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]];
const DI = NEIGHBOURS.map((e) => e[0]), DJ = NEIGHBOURS.map((e) => e[1]), LEN = NEIGHBOURS.map((e) => e[2]);
const ENEMY_STRUCT_COST = 14;
const OWN_STRUCT_COST = 80;
const SOLID_CELL_COST = 40; // a cell centre inside a static solid: stepping out of one is allowed, routing through is not worth it
/** Does the segment (a, b) cross box c { x, z, c, s (cos, sin of its yaw), hx, hz } grown by `margin`? (slab test in the box's axes) */
function crosses(c, ax, az, bx, bz, margin) {
  const lx0 = (ax - c.x) * c.c - (az - c.z) * c.s, lz0 = (ax - c.x) * c.s + (az - c.z) * c.c;
  const lx1 = (bx - c.x) * c.c - (bz - c.z) * c.s, lz1 = (bx - c.x) * c.s + (bz - c.z) * c.c;
  let t0 = 0, t1 = 1;
  for (const [o, d, h] of [[lx0, lx1 - lx0, c.hx + margin], [lz0, lz1 - lz0, c.hz + margin]]) {
    if (Math.abs(d) < 1e-9) { if (Math.abs(o) > h) return false; continue; }
    let a = (-h - o) / d, b = (h - o) / d;
    if (a > b) [a, b] = [b, a];
    t0 = Math.max(t0, a); t1 = Math.min(t1, b);
    if (t0 > t1) return false;
  }
  return true;
}
const REFRESH = NAV.refresh; // seconds: a stale field is rebuilt at most this often

const BASE_CACHE = new Map(); // baseKey -> Float32Array of terrain costs (insertion order = age; NAV.baseCacheMax entries)
/** Everything the terrain costs depend on: the seed, the arena, the flats (with the ground height each settled at) and the radius. */
const baseKey = (terrain, radius) => `${terrain.seed}|${terrain.arena?.radius ?? ''}|${radius}|${terrain.lanes?.key ?? ''}|${JSON.stringify(terrain.cities.map((c) => [c.x, c.z, c.radius, c.blend, c.ground]))}`;

export class NavGrid {
  constructor(terrain, radius) {
    this.cell = CELL;
    this.n = Math.ceil((radius * 2) / CELL);
    this.origin = -radius;
    const n = this.n;
    this.base = new Float32Array(n * n);
    this.owner = new Int32Array(n * n).fill(-1);
    this.ownerTeam = new Int8Array(n * n).fill(-1);
    this.ownerWall = new Uint8Array(n * n); // 1: the owner is a wall
    this.edges = new Uint8Array(n * n); // bit k set: the step from this cell to NEIGHBOURS[k] crosses a static solid
    // Walls block their own team exactly (the gap between two gate walls is narrower than a cell): per team, the boxes and the steps
    // between cells they cross (bits as in `edges`). A crossing costs NAV.wallCross rather than being cut: a team can seal itself in.
    this.walls = [[], []];
    this.wallEdges = [new Uint8Array(n * n), new Uint8Array(n * n)];
    this.version = 0;
    this.fields = new Map();
    this.pool = [];        // recycled Float32Array(N) buffers from evicted flow fields
    this.costs = new Map(); // team -> { version, cost: Float32Array } (per-team cell costs, rebuilt when the structures change)
    this.stamp = -1; this.builds = 0; // builds so far at game time `stamp` (fieldBudgeted)
    // The terrain cost of every cell is a pure function of the terrain (seed, flats, arena) and the radius, and sampling it is
    // most of a match's start-up time: matches on the same map copy it from a small cache (the copy is ours to change: setBlockers).
    const key = baseKey(terrain, radius);
    const hit = BASE_CACHE.get(key);
    if (hit) { this.base.set(hit); return; }
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const [x, z] = this.center(i, j);
        const idx = j * n + i;
        if (Math.hypot(x, z) > radius - 55) { this.base[idx] = Infinity; continue; }
        // Lane maps: the highland past the cliffs is closed; the strip along the cliff foot costs a little more.
        const wd = terrain.wallDepth ? terrain.wallDepth(x, z) : -Infinity;
        if (wd > LANES.nav.wall) { this.base[idx] = Infinity; continue; }
        const h = terrain.heightAt(x, z);
        const gx = terrain.heightAt(x + 2, z) - terrain.heightAt(x - 2, z);
        const gz = terrain.heightAt(x, z + 2) - terrain.heightAt(x, z - 2);
        const slope = Math.hypot(gx, gz) / 4;
        let cost = 1 + slope * slope * 4;
        if (slope > 1.4) cost += 30;           // cliffs: possible only with jumps, avoid
        if (h < SEA_LEVEL - 0.6) cost += 1.5;  // wading is slow
        if (wd > -LANES.nav.nearWall) cost += LANES.nav.nearCost;
        this.base[idx] = cost;
      }
    }
    BASE_CACHE.set(key, this.base.slice());
    if (BASE_CACHE.size > NAV.baseCacheMax) BASE_CACHE.delete(BASE_CACHE.keys().next().value);
  }

  center(i, j) { return [this.origin + (i + 0.5) * CELL, this.origin + (j + 0.5) * CELL]; }
  cellOf(x, z) {
    const i = Math.floor((x - this.origin) / CELL), j = Math.floor((z - this.origin) / CELL);
    if (!(i >= 0 && j >= 0 && i < this.n && j < this.n)) return -1;
    return j * this.n + i;
  }

  /**
   * Marks static solids (box colliders, see shared/collision.js) that bots cannot walk through: cells whose centre
   * is within `margin` of one get a high cost, and every step between neighbouring cells that crosses
   * one is cut, so routes go through the gaps. Called once at match start (outposts); not undone.
   */
  setBlockers(solids, margin = 0.7) {
    const n = this.n;
    for (const c of solids) {
      this.markSteps(c, margin, this.edges, (j, i, x, z) => { if (crosses(c, x, z, x, z, margin)) this.base[j * n + i] += SOLID_CELL_COST; });
    }
    this.version++;
  }

  /** Sets bit k in `edges` for every step to NEIGHBOURS[k] that crosses box c grown by margin; each(j, i, x, z) for the cells around it. */
  markSteps(c, margin, edges, each = null) {
    const n = this.n;
    const ex = Math.abs(c.c) * c.hx + Math.abs(c.s) * c.hz + margin + CELL, ez = Math.abs(c.s) * c.hx + Math.abs(c.c) * c.hz + margin + CELL;
    const i0 = Math.max(0, Math.floor((c.x - ex - this.origin) / CELL)), i1 = Math.min(n - 1, Math.floor((c.x + ex - this.origin) / CELL));
    const j0 = Math.max(0, Math.floor((c.z - ez - this.origin) / CELL)), j1 = Math.min(n - 1, Math.floor((c.z + ez - this.origin) / CELL));
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const [x, z] = this.center(i, j);
        each?.(j, i, x, z);
        for (let k = 0; k < 8; k++) {
          const ni = i + DI[k], nj = j + DJ[k];
          if (ni < 0 || nj < 0 || ni >= n || nj >= n) continue;
          const [x2, z2] = this.center(ni, nj);
          if (crosses(c, x, z, x2, z2, margin)) edges[j * n + i] |= 1 << k;
        }
      }
    }
  }

  /** The blockers so far (terrain costs plus cut steps), to put back with restore() if a trial setBlockers turns out badly. */
  snapshot() { return { base: this.base.slice(), edges: this.edges.slice() }; }

  restore(s) { this.base.set(s.base); this.edges.set(s.edges); this.version++; }

  /**
   * Cell indices reachable from cell `idx` over steps no static solid cuts, visiting only cells for which open(i, j, x, z) is
   * true (x, z = the cell's centre). Used at match start to check that a group of solids leaves the open ground connected.
   */
  reach(idx, open) {
    const n = this.n, seen = new Set(), stack = [];
    const visit = (k) => {
      if (k < 0 || seen.has(k)) return;
      const i = k % n, j = (k - i) / n, [x, z] = this.center(i, j);
      if (!open(i, j, x, z)) return;
      seen.add(k); stack.push(k);
    };
    visit(idx);
    while (stack.length) {
      const k = stack.pop(), i = k % n, j = (k - i) / n;
      for (let d = 0; d < 8; d++) {
        if (this.edges[k] & (1 << d)) continue;
        const ni = i + DI[d], nj = j + DJ[d];
        if (ni >= 0 && nj >= 0 && ni < n && nj < n) visit(nj * n + ni);
      }
    }
    return seen;
  }

  /** Re-marks every structure (after one is added or removed). */
  setStructures(structures) {
    this.owner.fill(-1);
    this.ownerTeam.fill(-1);
    this.walls = [[], []];
    for (const e of this.wallEdges) e.fill(0);
    for (const s of structures) {
      if (STRUCTURES[s.type].wall && this.walls[s.team]) {
        for (const b of STRUCTURES[s.type].solids) {
          const box = { x: s.x, z: s.z, c: Math.cos(s.rot), s: Math.sin(s.rot), hx: b.hx, hz: b.hz };
          this.walls[s.team].push(box);
          this.markSteps(box, NAV.wallMargin, this.wallEdges[s.team]);
        }
      }
      for (const c of footprintCircles(s.type, s.x, s.z, s.rot)) {
        const r = c.r + 0.8 + CELL * 0.5; // cells whose centre is within half a cell of it
        const i0 = Math.floor((c.x - r - this.origin) / CELL), i1 = Math.floor((c.x + r - this.origin) / CELL);
        const j0 = Math.floor((c.z - r - this.origin) / CELL), j1 = Math.floor((c.z + r - this.origin) / CELL);
        for (let j = Math.max(0, j0); j <= Math.min(this.n - 1, j1); j++) {
          for (let i = Math.max(0, i0); i <= Math.min(this.n - 1, i1); i++) {
            const [cx, cz] = this.center(i, j);
            if ((cx - c.x) ** 2 + (cz - c.z) ** 2 > r * r) continue;
            this.owner[j * this.n + i] = s.id;
            this.ownerTeam[j * this.n + i] = s.team;
            this.ownerWall[j * this.n + i] = STRUCTURES[s.type].wall ? 1 : 0;
          }
        }
      }
    }
    this.version++;
  }

  cost(team, idx) {
    const b = this.base[idx];
    const t = this.ownerTeam[idx];
    if (t < 0) return b;
    if (t !== team) return b + ENEMY_STRUCT_COST;
    return b + (this.ownerWall[idx] ? NAV.wallNear : OWN_STRUCT_COST); // an own wall costs where it is crossed (wallEdges)
  }

  /**
   * Flow field for `team` towards a goal: { kind: 'point', x, z } or
   * { kind: 'structure', id, cells? }. Cached; rebuilt when structures change (throttled).
   */
  field(team, goal, now) {
    const key = goal.kind === 'structure' ? `${team}:s${goal.id}` : `${team}:p${this.cellOf(goal.x, goal.z)}`;
    let f = this.fields.get(key);
    if (f && (f.version === this.version || now - f.built < REFRESH)) { f.used = now; return f; }
    return this.build(team, goal, key, now);
  }

  /**
   * Like field(), but a build counts against NAV.buildsPerTick per game time `now`: over budget it returns the stale field
   * it has, or null (the caller steers straight for a tick) when there is none. Keeps bursts of re-pathing off one tick.
   */
  fieldBudgeted(team, goal, now) {
    const key = goal.kind === 'structure' ? `${team}:s${goal.id}` : `${team}:p${this.cellOf(goal.x, goal.z)}`;
    const f = this.fields.get(key);
    if (f && (f.version === this.version || now - f.built < REFRESH)) { f.used = now; return f; }
    if (this.stamp !== now) { this.stamp = now; this.builds = 0; }
    if (this.builds >= NAV.buildsPerTick) { if (f) f.used = now; return f ?? null; }
    this.builds++;
    return this.build(team, goal, key, now);
  }

  build(team, goal, key, now) {
    const seeds = [];
    if (goal.kind === 'structure') {
      for (let i = 0; i < this.owner.length; i++) if (this.owner[i] === goal.id) seeds.push(i);
    }
    if (!seeds.length) {
      const idx = this.open(this.cellOf(goal.x, goal.z));
      if (idx >= 0) seeds.push(idx);
    }
    const f = { key, team, dist: this.dijkstra(team, seeds), version: this.version, built: now, used: now, goal };
    this.fields.set(key, f);
    if (this.fields.size > NAV.cacheMax) {
      let oldest = null;
      for (const g of this.fields.values()) if (!oldest || g.used < oldest.used) oldest = g;
      this.fields.delete(oldest.key);
      if (this.pool.length < NAV.cacheMax) this.pool.push(oldest.dist);
    }
    return f;
  }

  /**
   * The nearest cell to `idx` that can be walked (finite terrain cost), searching square rings out to NAV.openSearch cells: a
   * goal up in a lane map's highland (or past the arena edge) is reached at the closest open ground instead. idx if it is open.
   */
  open(idx) {
    if (idx < 0 || this.base[idx] !== Infinity) return idx;
    const n = this.n, i0 = idx % n, j0 = (idx - i0) / n;
    for (let r = 1; r <= NAV.openSearch; r++) {
      let best = -1, bd = Infinity;
      for (let j = j0 - r; j <= j0 + r; j++) {
        for (let i = i0 - r; i <= i0 + r; i++) {
          if (Math.max(Math.abs(i - i0), Math.abs(j - j0)) !== r || i < 0 || j < 0 || i >= n || j >= n) continue;
          const k = j * n + i;
          if (this.base[k] === Infinity) continue;
          const d = (i - i0) ** 2 + (j - j0) ** 2;
          if (d < bd) { bd = d; best = k; }
        }
      }
      if (best >= 0) return best;
    }
    return idx;
  }

  /** Every cell's cost for `team` (same numbers as cost(team, idx)), cached until the structures or solids change. */
  costsFor(team) {
    let c = this.costs.get(team);
    if (c && c.version === this.version) return c.cost;
    const N = this.n * this.n, cost = c?.cost ?? new Float32Array(N);
    for (let i = 0; i < N; i++) cost[i] = this.cost(team, i);
    this.costs.set(team, { version: this.version, cost });
    return cost;
  }

  dijkstra(team, seeds) {
    const n = this.n, N = n * n;
    const dist = (this.pool.pop() ?? new Float32Array(N)).fill(Infinity);
    const heap = this.heap ??= {
      ids: new Int32Array(N),
      keys: new Float32Array(N),
      pos: new Int32Array(N),
      dIdx: new Int32Array([1, -1, n, -n, n + 1, -n + 1, n - 1, -n - 1]),
      di: new Int32Array(DI),
      dj: new Int32Array(DJ),
      len: new Float64Array(LEN),
    };
    const { ids: hIds, keys: hKeys, pos: hPos, dIdx, di, dj, len } = heap;
    hPos.fill(-1);
    let size = 0;
    const cost = this.costsFor(team), edges = this.edges, walls = this.wallEdges[team];
    for (let sIdx = 0; sIdx < seeds.length; sIdx++) {
      const s = seeds[sIdx];
      if (dist[s] === 0) continue;
      dist[s] = 0;
      hIds[size] = s; hKeys[size] = 0; hPos[s] = size++;
    }
    while (size > 0) {
      const idx = hIds[0];
      hPos[idx] = -2;
      const lastId = hIds[--size], lastKey = hKeys[size];
      if (size > 0) {
        let i = 0;
        for (;;) {
          let c = (i << 1) + 1;
          if (c >= size) break;
          if (c + 1 < size && hKeys[c + 1] < hKeys[c]) c++;
          if (hKeys[c] >= lastKey) break;
          const cid = hIds[c];
          hIds[i] = cid; hKeys[i] = hKeys[c]; hPos[cid] = i;
          i = c;
        }
        hIds[i] = lastId; hKeys[i] = lastKey; hPos[lastId] = i;
      }
      const d = dist[idx];
      const ci = idx % n, cj = (idx - ci) / n;
      const c0 = cost[idx];
      const blocked = edges[idx], walled = walls ? walls[idx] : 0;
      const edge = ci === 0 || cj === 0 || ci === n - 1 || cj === n - 1;
      for (let k = 0; k < 8; k++) {
        if (blocked & (1 << k)) continue;
        if (edge) {
          const ni = ci + di[k], nj = cj + dj[k];
          if (ni < 0 || nj < 0 || ni >= n || nj >= n) continue;
        }
        const nidx = idx + dIdx[k];
        const c1 = cost[nidx];
        if (c1 === Infinity) continue;
        const nd = d + (c0 === Infinity ? c1 : (c0 + c1) * 0.5) * len[k] + (walled & (1 << k) ? NAV.wallCross : 0);
        if (nd < dist[nidx]) {
          dist[nidx] = nd;
          let hi = hPos[nidx];
          if (hi < 0) hi = size++;
          while (hi > 0) {
            const p = (hi - 1) >> 1;
            if (hKeys[p] <= nd) break;
            const pid = hIds[p];
            hIds[hi] = pid; hKeys[hi] = hKeys[p]; hPos[pid] = hi;
            hi = p;
          }
          hIds[hi] = nidx; hKeys[hi] = nd; hPos[nidx] = hi;
        }
      }
    }
    return dist;
  }

  /** A cell sealed in by static solids (a crate's cell): head for its best open neighbour, ignoring the cut steps. */
  escape(f, idx) {
    const n = this.n, i = idx % n, j = (idx - i) / n;
    let best = -1, bd = Infinity;
    for (const [di, dj] of NEIGHBOURS) {
      const ni = i + di, nj = j + dj;
      if (ni < 0 || nj < 0 || ni >= n || nj >= n) continue;
      const d = f.dist[nj * n + ni];
      if (d < bd) { bd = d; best = nj * n + ni; }
    }
    if (best < 0) return null;
    const [cx, cz] = this.center(best % n, Math.floor(best / n));
    return { x: cx, z: cz, d: bd + CELL, idx: best };
  }

  /**
   * Beside the team's own walls: the cell centre within two cells that a straight walk from (x, z) reaches without touching a wall
   * and that is nearest the goal, the walk included. The place itself counts, not its cell: a wall may run between the two.
   */
  pastWalls(f, x, z, idx, near) {
    const n = this.n, i = idx % n, j = (idx - i) / n;
    let best = null, bd = Infinity;
    for (let nj = Math.max(0, j - 2); nj <= Math.min(n - 1, j + 2); nj++) {
      for (let ni = Math.max(0, i - 2); ni <= Math.min(n - 1, i + 2); ni++) {
        const k = nj * n + ni;
        if (this.base[k] === Infinity || f.dist[k] === Infinity) continue;
        const [cx, cz] = this.center(ni, nj), len = Math.hypot(cx - x, cz - z), d = f.dist[k] + len / CELL;
        if (len < NAV.wallArrive || d >= bd || near.some((w) => crosses(w, x, z, cx, cz, NAV.wallTouch))) continue;
        bd = d; best = { x: cx, z: cz, d: f.dist[idx], idx: k };
      }
    }
    return best;
  }

  /**
   * Where to head next from (x, z) on a field: the centre of the cheapest neighbouring cell
   * two steps ahead (smoother than one). Returns { x, z, d, idx } or null (no route).
   */
  next(f, x, z) {
    let idx = this.cellOf(x, z);
    if (idx < 0) return null;
    if (f.dist[idx] === Infinity) return this.escape(f, idx);
    const d0 = f.dist[idx];
    const near = this.walls[f.team]?.filter((w) => Math.abs(w.x - x) < NAV.wallLook && Math.abs(w.z - z) < NAV.wallLook);
    if (near?.length) { const by = this.pastWalls(f, x, z, idx, near); if (by) return by; }
    for (let step = 0; step < 2; step++) {
      if (step && this.edges[idx]) break; // beside a static solid: one step at a time, so the heading never clips its corner
      const n = this.n, i = idx % n, j = (idx - i) / n;
      let best = idx, bd = f.dist[idx];
      for (let k = 0; k < 8; k++) {
        if (this.edges[idx] & (1 << k)) continue;
        const ni = i + NEIGHBOURS[k][0], nj = j + NEIGHBOURS[k][1];
        if (ni < 0 || nj < 0 || ni >= n || nj >= n) continue;
        const nidx = nj * n + ni;
        if (f.dist[nidx] < bd) { bd = f.dist[nidx]; best = nidx; }
      }
      if (best === idx) break;
      idx = best;
    }
    const [cx, cz] = this.center(idx % this.n, Math.floor(idx / this.n));
    return { x: cx, z: cz, d: d0, idx };
  }
}
