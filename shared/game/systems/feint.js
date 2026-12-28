// Feints with Echoes (DESIGN §17.27). While soldiers attack, their runs are recorded. A feint blows the same war horns as a real assault and
// sends holograms down those recorded runs: the enemy sees soldiers moving as soldiers move, because soldiers did. What gives them away is
// what they do not do. Numbers: feint-data.js.
//
// API (match.feint): call(team) -> { ok } | { error }, check(team) -> null | text, of(team) -> { until, exposed } | null, readyAt(team), tracks(team) (kept runs),
//   echoes(team) -> entities, record(team, track) (tests), stats.
// Wire: client -> match `feint` {} (commander only); match -> own team `fnt` { ready, n (runs kept), need, on }; to the enemy `fnt` { seen: 1 } when they see through it.
//   snap.sys.feint: rows [id, x, z, yaw, soldier (player id) whose run it is, weapon, team, seen through 0|1] of the Echoes this player's team can see (its own always). They are sent apart from the
//   soldiers' rows, so a changed client could tell them apart; an honest one draws both alike.

import { getRace } from '../../races.js';
import { FEINT as F, FEINT_AI as A, FEINT_TEXT as T } from '../feint-data.js';
import { ASSAULT_TEXT } from '../assault-data.js';
import { STRUCTURES } from '../data.js';

const r1 = (v) => Math.round(v * 10) / 10, r2 = (v) => Math.round(v * 100) / 100;
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export default function feint(match) {
  const runs = new Map();              // soldier id -> { pts: [[x, z, yaw]], tail: samples left | null }
  const library = [[], []];            // kept tracks: { pts, race, unit, pid, weapon, at }
  const cur = [null, null];            // { hornsAt, horns, until, exposed, echoes: [{ e, track, from }], x, z }
  const ready = [0, 0], sent = ['', ''];
  let recAt = 0, num = 1;
  const stats = { recorded: [0, 0], called: [0, 0], echoes: [0, 0], burst: [0, 0], exposed: [0, 0], ran: [0, 0] };

  // ---------------------------------------------------------------- recording

  const near = (team, p) => [...match.structures.values()].some((s) => s.team !== team && flat(s, p) < F.rec.contact + STRUCTURES[s.type].radius);
  function record(team, t) {
    library[team].push({ at: match.time, ...t });
    if (library[team].length > F.rec.library) library[team].shift();
    stats.recorded[team]++;
  }
  function keep(p, r) {
    runs.delete(p.id);
    let len = 0;
    for (let i = 1; i < r.pts.length; i++) len += Math.hypot(r.pts[i][0] - r.pts[i - 1][0], r.pts[i][1] - r.pts[i - 1][1]);
    if (len >= F.rec.minLen) record(p.team, { pts: r.pts, race: p.race, unit: p.unit ?? 1, pid: p.id, weapon: p.arsenal?.cur ?? 'blade' });
  }
  function sample() {
    const max = F.rec.keep / F.rec.every;
    for (const p of match.players.values()) {
      if (p.role !== 'soldier' || !p.alive || !p.pos) { runs.delete(p.id); continue; }
      let r = runs.get(p.id);
      if (!r) runs.set(p.id, r = { pts: [], tail: null });
      const last = r.pts[r.pts.length - 1];
      if (last && Math.hypot(p.pos.x - last[0], p.pos.z - last[1]) > 14) r.pts.length = 0; // carried off (a recall, a fresh spawn): no run
      r.pts.push([r1(p.pos.x), r1(p.pos.z), r2(p.yaw)]);
      if (r.tail === null) { if (r.pts.length > max) r.pts.shift(); if (r.pts.length > 8 && near(p.team, p.pos)) r.tail = F.rec.tail / F.rec.every; } else if (--r.tail <= 0) keep(p, r);
    }
  }

  // ---------------------------------------------------------------- the feint

  function check(team) {
    if (match.over) return T.over;
    if (cur[team]) return T.running;
    if (match.time < ready[team]) return T.wait(Math.ceil(ready[team] - match.time));
    if (library[team].length < F.rec.minTracks) return T.tracks(library[team].length, F.rec.minTracks);
    return match.teams[team].flux < F.cost ? T.poor(F.cost) : null;
  }
  function call(team) {
    const error = check(team);
    if (error) return { error };
    match.teams[team].flux -= F.cost;
    // One attack: the runs nearest to where the latest one ended.
    const lib = library[team], end = (t) => ({ x: t.pts[t.pts.length - 1][0], z: t.pts[t.pts.length - 1][1] }), goal = end(lib[lib.length - 1]);
    const picked = lib.slice().sort((a, b) => flat(end(a), goal) - flat(end(b), goal) || b.at - a.at).slice(0, F.echoes);
    const hornsAt = match.time + F.rise, start = picked[0].pts[0];
    cur[team] = {
      hornsAt, horns: false, exposed: 0, x: start[0], z: start[1],
      echoes: picked.map((track, i) => ({ track, from: hornsAt + i * F.spread, e: null, done: false, watched: 0 })),
    };
    ready[team] = match.time + F.cooldown;
    stats.called[team]++;
    match.toTeam(team, { t: 'note', m: T.sent });
    match.hook('onMuster', team, start[0], start[1], 'gather', true); // to a wiretap it sounds like any other assault
    return { ok: true };
  }

  function rise(team, q) {
    const race = getRace(q.track.race), [x, z, yaw] = q.track.pts[0];
    q.e = match.addEntity({
      id: `h${num++}`, team, kind: 'decoy', decoy: true, echo: true, targetable: true, race: q.track.race, unit: q.track.unit, pid: q.track.pid, weapon: q.track.weapon, yaw,
      pos: { x, y: match.terrain.heightAt(x, z), z }, vel: { x: 0, y: 0, z: 0 }, radius: race.radius + 0.1, height: race.height, hp: F.hp, maxHp: F.hp, defense: F.defense,
      damage(dmg) { q.e.hp -= dmg; if (q.e.hp <= 0 && !q.done) { stats.burst[team]++; end(q); } },
    });
    stats.echoes[team]++;
  }
  function end(q) { q.done = true; if (q.e) { match.removeEntity(q.e); q.e = null; } }
  function walk(q) {
    const t = (match.time - q.from) / F.rec.every, i = Math.floor(t), pts = q.track.pts;
    if (i >= pts.length - 1) return end(q);
    const a = pts[i], b = pts[i + 1], k = t - i, turn = Math.atan2(Math.sin(b[2] - a[2]), Math.cos(b[2] - a[2]));
    const p = q.e.pos, x = a[0] + (b[0] - a[0]) * k, z = a[1] + (b[1] - a[1]) * k;
    q.e.vel.x = (b[0] - a[0]) / F.rec.every; q.e.vel.z = (b[1] - a[1]) / F.rec.every;
    p.x = x; p.z = z; p.y = match.terrain.heightAt(x, z);
    q.e.yaw = a[2] + turn * k;
  }
  /** An enemy soldier close to an Echo with a clear view of it sees through the lot. */
  function watch(team, q, dt) {
    const e = q.e, up = e.height * 0.7;
    const seen = [...match.players.values()].some((p) => p.team !== team && p.role === 'soldier' && p.alive && flat(p.pos, e.pos) < F.expose.range
      && match.los([p.pos.x, p.pos.y + 1.6, p.pos.z], [e.pos.x, e.pos.y + up, e.pos.z]));
    q.watched = seen ? q.watched + dt : 0;
    return q.watched >= F.expose.seconds;
  }
  function expose(team) {
    const c = cur[team];
    c.exposed = match.time;
    stats.exposed[team]++;
    match.toTeam(1 - team, { t: 'fnt', seen: 1 });
    match.toTeam(1 - team, { t: 'alert', m: T.exposed });
    match.toTeam(team, { t: 'note', m: T.seen });
    const ai = match.teams[1 - team].ai;
    if (ai) ai.heeded = null; // its bots stand down
  }
  const echoes = (team) => (cur[team]?.echoes ?? []).filter((q) => q.e).map((q) => q.e);
  const state = (team) => ({ ready: r1(ready[team]), n: library[team].length, need: F.rec.minTracks, on: cur[team] ? 1 : 0 });
  const canSee = (p, e) => p.role === 'spectator' || p.team === e.team || !match.vision || match.vision.visibleTo(p.team, e.pos.x, e.pos.z);

  match.feint = { call, check, of: (team) => cur[team], readyAt: (team) => ready[team], tracks: (team) => library[team], echoes, record, stats };

  // Bots take them for soldiers, the way they do decoys, until somebody has seen through them.
  const ab = match.abilities;
  if (ab?.decoys) {
    const orig = ab.decoys;
    ab.decoys = Object.assign(() => [...orig(), ...[0, 1].flatMap((team) => (cur[team]?.exposed ? [] : echoes(team))).map((e) => ({ id: e.id, team: e.team, x: e.pos.x, y: e.pos.y, z: e.pos.z }))], orig);
  }

  return {
    id: 'feint',
    observe: true, // spectators see it (index.js)
    tick(dt) {
      const t = match.time;
      if (t >= recAt) { recAt = t + F.rec.every; sample(); }
      for (const team of [0, 1]) {
        const c = cur[team];
        if (c) {
          if (!c.horns && t >= c.hornsAt) {
            c.horns = true;
            match.toTeam(1 - team, { t: 'alert', m: ASSAULT_TEXT.warn });
            match.hook('onMuster', team, c.x, c.z, 'horns', true);
          }
          for (const q of c.echoes) {
            if (q.done || t < q.from) continue;
            if (!q.e) rise(team, q);
            walk(q);
            if (q.e && !c.exposed && watch(team, q, dt)) expose(team);
          }
          if (c.exposed && t - c.exposed > F.exposedFor) c.echoes.forEach(end);
          if (c.echoes.every((q) => q.done)) { cur[team] = null; if (!c.exposed) stats.ran[team]++; }
        }
        const s = state(team), k = JSON.stringify(s);
        if (k !== sent[team]) { sent[team] = k; match.toTeam(team, { t: 'fnt', ...s }); }
      }
    },
    onKill(v) { const r = runs.get(v.id); if (r?.tail !== null && r) keep(v, r); else runs.delete(v.id); },
    /** War horns, real or not: an AI commander puts a few soldiers in front of its stronghold. It cannot tell which they are. */
    onMuster(team, x, z, phase) {
      const foe = match.teams[1 - team];
      if (phase !== 'horns' || foe.commander !== null || !foe.stronghold) return;
      const h = foe.stronghold, d = flat(h, { x, z }) || 1, n = [...match.players.values()].filter((p) => p.team === foe.id && p.role === 'soldier').length;
      foe.ai?.heed?.(h.x + (x - h.x) / d * A.heed.ahead, h.z + (z - h.z) / d * A.heed.ahead, A.heed.seconds, Math.max(A.heed.men, Math.round(n * A.heed.share)));
    },
    turretTargets: (cands) => (cur[0] || cur[1] ? cands.filter((c) => !c.q.echo) : cands),
    messages: {
      feint(p) {
        if (p.role !== 'commander') return;
        const r = call(p.team);
        if (r.error) p.client?.send({ t: 'err', m: r.error });
      },
    },
    welcome: (p) => (p.role === 'spectator' ? undefined : state(p.team)),
    snapshot(p) {
      if (!cur[0] && !cur[1]) return undefined;
      const out = [];
      for (const team of [0, 1]) for (const e of echoes(team)) if (canSee(p, e)) out.push([e.id, r2(e.pos.x), r2(e.pos.z), r2(e.yaw), e.pid, e.weapon, team, cur[team].exposed ? 1 : 0]);
      return out.length ? out : undefined;
    },
  };
}
