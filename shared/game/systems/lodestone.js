// Lodestones (DESIGN §17.26). Every shower leaves one behind. A soldier who carries it drags the next star's landing point after them; it lands
// as a blast on whatever is there, friend or foe, and leaves its ore. A fallen or thrown stone keeps pulling from where it lies, so the
// defenders can kill the carrier, pick it up and run it back out. Numbers: lodestone-data.js; the stars themselves: systems/starfall.js.
//
// API (match.lodestone): stones() -> [{ id, x, z, held (soldier) | null, live, team }], carrying(p) -> stone | null, near(p) -> stone | null, catching(stone) -> star
//   index | -1, take(p), toss(p), drop(p), add(x, z) (tests), stats.
// Wire: `lode` { k: 'st', l: [[id, x, z, live 0|1, carrier id | null, team | null, star index | -1]] } on every change, 4 times a second to everyone while a star
//   is coming (before that an enemy carrier's row is left out), { k: 'boom', x, z, r, hits: [n0, n1] }; welcome.sys.lodestone { l }.

import { STRUCTURES } from '../data.js';
import { combineStats } from '../stats.js';
import { LODESTONE as L, LODE_TAKE, LODE_THROW, LODE_TEXT as T, ACTION_LIST } from '../lodestone-data.js';

const r1 = (v) => Math.round(v * 10) / 10;
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export default function lodestone(match) {
  const stones = new Map();
  let num = 1, tellAt = 0, dirty = false, caught = [null, null], warned = [false, false];
  const stats = { born: 0, taken: [0, 0], thrown: [0, 0], lost: [0, 0], returned: [0, 0], drags: 0, hits: [0, 0], own: [0, 0], strongholds: 0, misses: 0, dead: 0 };

  const posOf = (s) => (s.held ? s.held.pos : s);
  const carrying = (p) => { for (const s of stones.values()) if (s.held === p) return s; return null; };
  function near(p) {
    let best = null, bd = L.take.range;
    for (const s of stones.values()) { if (s.held) continue; const d = flat(s, p.pos); if (d <= bd) { bd = d; best = s; } }
    return best;
  }
  const ok = (x, z) => match.terrain.walkable(x, z, 1) && !match.colliders.pointBlocked(x, match.terrain.heightAt(x, z) + 1, z);

  function add(x, z) {
    while (stones.size >= L.max) { // the oldest one nobody ever took goes
      const old = [...stones.values()].find((s) => !s.held && !s.live);
      if (!old) return null;
      stones.delete(old.id);
    }
    const s = { id: `l${num++}`, x: r1(x), z: r1(z), held: null, live: false, team: null, since: match.time };
    stones.set(s.id, s);
    stats.born++; dirty = true;
    return s;
  }
  function take(p) {
    if (carrying(p)) return T.held;
    const s = near(p);
    if (!s) return T.far;
    if (s.live && s.team !== p.team) stats.returned[p.team]++;
    s.held = p; s.live = true; s.team = p.team;
    stats.taken[p.team]++; dirty = true;
    match.refreshStats(p);
    match.toTeam(p.team, { t: 'note', m: T.taken(p.name) });
    return null;
  }
  function lay(s, x, z) {
    const p = s.held;
    s.held = null; s.x = r1(x); s.z = r1(z); s.since = match.time; dirty = true;
    if (p?.alive) match.refreshStats(p);
  }
  function drop(p) { const s = carrying(p); if (s) { stats.lost[p.team]++; lay(s, p.pos.x, p.pos.z); } return s; }
  /** Throws it ahead of p, short of whatever stands in the way. */
  function toss(p) {
    const s = carrying(p);
    if (!s) return T.none;
    const dx = -Math.sin(p.yaw), dz = -Math.cos(p.yaw);
    let x = p.pos.x, z = p.pos.z;
    for (let d = 1; d <= L.throw.dist; d++) {
      const nx = p.pos.x + dx * d, nz = p.pos.z + dz * d;
      if (!ok(nx, nz)) break;
      x = nx; z = nz;
    }
    stats.thrown[p.team]++;
    lay(s, x, z);
    return null;
  }

  // ---------------------------------------------------------------- the pull

  /** Which star each live stone catches: every star takes the live stone nearest to it, each stone one star at most. */
  function pairs() {
    const next = match.starfall?.next, out = [null, null];
    if (!next) return out;
    const all = [];
    next.spots.forEach((p, i) => { for (const s of stones.values()) if (s.live) { const d = flat(posOf(s), p); if (d <= L.reach) all.push({ i, s, d }); } });
    all.sort((a, b) => a.d - b.d || a.i - b.i);
    for (const { i, s } of all) if (!out[i] && !out.includes(s)) out[i] = s;
    return out;
  }
  function drag(dt) {
    const next = match.starfall?.next;
    if (!next) { caught = [null, null]; warned = [false, false]; return; }
    if (next.at - match.time <= L.lock) return;
    const now = pairs();
    now.forEach((s, i) => {
      if (!s) return;
      if (caught[i] !== s) { stats.drags++; if (s.held) s.held.client?.send({ t: 'note', m: T.caught }); }
      const p = next.spots[i], to = posOf(s), d = flat(p, to), step = Math.min(d, L.pull * dt);
      if (d > 0.05 || !next.pulled[i]) match.starfall.steer(i, p.x + (to.x - p.x) / (d || 1) * step, p.z + (to.z - p.z) / (d || 1) * step);
      const foe = 1 - s.team; // whose base is it going to?
      if (!warned[foe] && [...match.structures.values()].some((q) => q.team === foe && flat(q, to) < L.near + STRUCTURES[q.type].radius)) {
        warned[foe] = true;
        match.toTeam(foe, { t: 'alert', m: T.danger, x: to.x, z: to.z });
      }
    });
    caught = now;
  }

  function blast(at, s) {
    const B = L.blast, hits = [0, 0], y = match.terrain.heightAt(at.x, at.z), by = s?.team ?? null;
    match.broadcast({ t: 'boom', kind: 'strike', pos: [at.x, y, at.z] });
    for (const q of [...match.players.values()]) {
      if (!q.alive || !q.pos) continue;
      const d = flat(q.pos, at);
      if (d < B.radius) match.damagePlayer(q, B.dmg * (1 - 0.5 * d / B.radius), null, 'star');
    }
    for (const q of [...match.structures.values()]) {
      const d = Math.max(0, flat(q, at) - STRUCTURES[q.type].radius);
      if (d >= B.radius) continue;
      hits[q.team]++;
      if (q.type === 'stronghold') stats.strongholds++;
      match.damageStructure(q, B.structDmg * (q.type === 'stronghold' ? B.stronghold : 1) * (1 - 0.5 * d / B.radius), null, 'star');
      if (match.over) break;
    }
    if (by !== null) { stats.hits[by] += hits[1 - by]; stats.own[by] += hits[by]; }
    if (!hits[0] && !hits[1]) stats.misses++;
    for (const team of [0, 1]) {
      if (hits[team]) match.toTeam(team, { t: 'alert', m: T.struck(hits[team]), x: at.x, z: at.z });
      if (hits[1 - team]) match.toTeam(team, { t: 'note', m: T.hit(hits[1 - team]) });
    }
    match.broadcast({ t: 'lode', k: 'boom', x: r1(at.x), z: r1(at.z), r: B.radius, hits });
  }

  // ---------------------------------------------------------------- wire

  const row = (s) => { const p = posOf(s); return [s.id, r1(p.x), r1(p.z), s.live ? 1 : 0, s.held?.id ?? null, s.team, caught.indexOf(s)]; };
  /** An enemy's carrier shows only while a star is coming. */
  const shown = (rows, p) => (p.role === 'spectator' || match.starfall?.next ? rows : rows.filter((r) => r[4] === null || r[5] === p.team));
  const rows = () => [...stones.values()].map(row);
  function tell() {
    match.broadcast({ t: 'lode', k: 'st', l: rows() });
    dirty = false;
    tellAt = match.time + (match.starfall?.next ? L.tell.warn : L.tell.calm);
  }

  match.lodestone = { stones: () => [...stones.values()], posOf, carrying, near, catching: (s) => caught.indexOf(s), take, toss, drop, add, stats };

  if (match.actions?.register) {
    match.actions.register(ACTION_LIST[0], (p) => take(p));
    match.actions.register(ACTION_LIST[1], (p) => toss(p));
    match.actions.provide((p) => (carrying(p) ? [LODE_THROW] : near(p) ? [LODE_TAKE] : null));
  }

  return {
    id: 'lodestone',
    tick(dt) {
      for (const s of [...stones.values()]) {
        if (s.held && (!s.held.alive || !match.players.has(s.held.id))) lay(s, s.held.pos.x, s.held.pos.z); // left the match
        if (s.live && !s.held && !match.starfall?.next && match.time - s.since > L.fizzle) {
          stones.delete(s.id); stats.dead++; dirty = true;
          if (s.team !== null) match.toTeam(s.team, { t: 'note', m: T.dead });
        }
      }
      drag(dt);
      if (dirty || (match.time >= tellAt && [...stones.values()].some((s) => s.held))) tell();
    },
    onKill(v) { drop(v); },
    onStarfall(shower, rocks) {
      const used = caught;
      caught = [null, null];
      for (const s of [...stones.values()]) if (used.includes(s) || (!s.held && !s.live)) { // what caught a star burns up with it; old ones nobody took crumble
        stones.delete(s.id);
        if (s.held?.alive) match.refreshStats(s.held);
      }
      shower.spots.forEach((p, i) => { if (used[i] && shower.pulled[i] && !match.over) blast(p, used[i]); });
      rocks.forEach((r, i) => {
        if (shower.middle && i > 0 && stones.size) return; // near the middle one stone, so that it is fought over
        for (let k = 0; k < 8; k++) {
          const a = match.map.bases[0].x * 0.01 + k * Math.PI / 4 + (i ? Math.PI : 0), x = r.x + Math.sin(a) * L.offset, z = r.z + Math.cos(a) * L.offset;
          if (ok(x, z)) { add(x, z); break; }
        }
      });
      dirty = true;
      match.broadcast({ t: 'note', m: T.born });
    },
    playerStats: (s, p) => (carrying(p) ? combineStats(s, { speed: L.carry.speed }) : s),
    canSprint: (go, p) => go && (L.carry.sprint || !carrying(p)),
    filterMessage: (msg, p) => (msg.t === 'lode' && msg.k === 'st' ? { ...msg, l: shown(msg.l, p) } : msg),
    observe: true, // spectators see it (index.js)
    welcome: (p) => ({ l: shown(rows(), p) }),
  };
}
