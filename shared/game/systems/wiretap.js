// Wiretaps (DESIGN §17.28). A tap on an enemy relay sends its team what the enemy commander says: orders, new buildings, production, assaults
// gathering, all of it `delay` s late. The relay's owners notice it by walking past. They can cut it out, or leave it in and have their
// commander send a false order down the wire; a feint (systems/feint.js) sounds like an assault on it too. Numbers: wiretap-data.js.
//
// API (match.wiretap): taps() -> [{ sid, team (who listens), owner, since, known }], on(sid) -> tap | null, plantable(p) / pullable(p) -> structure | null,
//   plant(p), pull(p), lie(team, { kind, x, z }) -> { ok } | { error }, lying(team), heard(team) -> lines, stats.
// Wire: client -> match `tap` { op: 'lie', kind?, x, z } (commander only); match -> own team `tap` { k: 'on', sid } | { k: 'off', sid } | { k: 'line', l } with l = { at, k: 'order' |
//   'build' | 'train' | 'muster', kind?, x?, z?, id?, st? }; to the tapped team { k: 'found', sid } | { k: 'cut', sid }; welcome.sys.wiretap { mine: [sid], found: [sid], lines }.

import { STRUCTURES, MATCH } from '../data.js';
import { intelOf } from '../ai-vision.js';
import { mulberry32 } from '../../terrain.js';
import { WIRETAP as W, TAP_PLANT, TAP_PULL, TAP_TEXT as T, ACTION_LIST, BOT_TAP as B } from '../wiretap-data.js';

const r1 = (v) => Math.round(v * 10) / 10;
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export default function wiretap(match) {
  const taps = new Map();                // structure id -> { sid, team, owner, since, known, near, leave }
  const queue = [];                      // { at, team (listener), line }
  const lines = [[], []], lieUntil = [0, 0], jobsSeen = [new Set(), new Set()];
  const rnd = mulberry32((match.seed ^ 0x7a9b1e) >>> 0);
  let jobAt = 0;
  const stats = { planted: [0, 0], found: [0, 0], cut: [0, 0], lines: [0, 0], lies: [0, 0], left: [0, 0], heeded: [0, 0], expired: 0 };

  const edge = (p, s) => flat(p.pos ?? p, s) - STRUCTURES[s.type].radius;
  const relays = () => [...match.structures.values()].filter((s) => s.type === W.type && s.hp > 0);
  const nearest = (p, ok) => relays().filter((s) => ok(s) && edge(p, s) <= W.range).sort((a, b) => edge(p, a) - edge(p, b))[0] ?? null;
  const plantable = (p) => nearest(p, (s) => s.team !== p.team && s.progress >= 1 && !taps.has(s.id));
  const pullable = (p) => nearest(p, (s) => s.team === p.team && !!taps.get(s.id)?.known);
  const mine = (team) => [...taps.values()].filter((t) => t.team === team);
  const pay = (p, n) => { p.credits = Math.min(MATCH.maxCredits, p.credits + n); };

  function plant(p) {
    const s = plantable(p);
    if (!s) return T.far;
    const old = mine(p.team);
    if (old.length >= W.max) end(old.sort((a, b) => a.since - b.since)[0]);
    taps.set(s.id, { sid: s.id, team: p.team, owner: p.id, since: match.time, known: false, near: 0, leave: false });
    stats.planted[p.team]++;
    pay(p, W.plant.credits);
    match.toTeam(p.team, { t: 'note', m: T.planted(p.name) });
    match.toTeam(p.team, { t: 'tap', k: 'on', sid: s.id });
    return null;
  }
  function pull(p) {
    const s = pullable(p);
    if (!s) return T.notap;
    end(taps.get(s.id));
    stats.cut[p.team]++;
    pay(p, W.pull.credits);
    match.toTeam(p.team, { t: 'note', m: T.cut(p.name) });
    return null;
  }
  function end(t) {
    if (!taps.delete(t.sid)) return;
    match.toTeam(t.team, { t: 'tap', k: 'off', sid: t.sid });
    match.toTeam(t.team, { t: 'note', m: T.lost });
    if (t.known) match.toTeam(1 - t.team, { t: 'tap', k: 'cut', sid: t.sid });
  }

  // ---------------------------------------------------------------- what goes down the wire

  const tapped = (team) => mine(1 - team).length > 0;
  /** Something team's commander said, for whoever listens in. */
  function say(team, line) { if (tapped(team)) queue.push({ at: match.time + W.delay, team: 1 - team, line }); }
  function lie(team, o) {
    if (!mine(1 - team).some((t) => t.known)) return { error: T.nolie };
    const x = Number(o.x), z = Number(o.z);
    if (!Number.isFinite(x) || !Number.isFinite(z) || Math.hypot(x, z) > match.map.radius) return { error: T.nolie };
    lieUntil[team] = match.time + W.lie.hold;
    stats.lies[team]++;
    say(team, { k: 'order', kind: o.kind === 'defend' || o.kind === 'move' ? o.kind : 'attack', x: r1(x), z: r1(z) });
    return { ok: true };
  }
  function hear(team, line) {
    const l = { at: r1(match.time), ...line };
    lines[team].push(l);
    if (lines[team].length > W.keep) lines[team].shift();
    stats.lines[team]++;
    match.toTeam(team, { t: 'tap', k: 'line', l });
    // The AI commander acts on it: an attack ordered at one of its buildings meets a few soldiers there.
    const ai = match.teams[team].commander === null ? match.teams[team].ai : null;
    if (!ai?.heed) return;
    const home = match.teams[team].stronghold;
    const at = line.k === 'muster' ? home : line.k === 'order' && line.kind === 'attack'
      ? [...match.structures.values()].filter((s) => s.team === team && s.type !== 'wall' && flat(s, line) < B.heed.near).sort((a, b) => flat(a, line) - flat(b, line))[0] : null;
    if (at && ai.heed(at.x, at.z, B.heed.seconds, B.heed.men)) stats.heeded[team]++;
  }
  /** The AI commander found a tap: it leaves some of them in and lies to them. */
  function aiLie(team, order) {
    if (match.teams[team].commander !== null || lieUntil[team] > match.time || order.kind !== 'attack' || !mine(1 - team).some((t) => t.known && t.leave)) return false;
    // The enemy building farthest from where it is really going.
    const foe = intelOf(match, team).structures().filter((s) => s.type !== 'wall').sort((a, b) => flat(b, order) - flat(a, order))[0];
    const at = foe ?? { x: -order.x, z: -order.z };
    return !!lie(team, { kind: 'attack', x: at.x, z: at.z }).ok;
  }

  match.wiretap = { taps: () => [...taps.values()], on: (sid) => taps.get(sid) ?? null, plantable, pullable, plant, pull, lie, lying: (team) => lieUntil[team] > match.time, heard: (team) => lines[team], stats };

  if (match.actions?.register) {
    match.actions.register(ACTION_LIST[0], (p) => plant(p));
    match.actions.register(ACTION_LIST[1], (p) => pull(p));
    match.actions.provide((p) => (pullable(p) ? [TAP_PULL] : plantable(p) ? [TAP_PLANT] : null));
  }

  function notice(dt) {
    for (const t of taps.values()) {
      const s = match.structures.get(t.sid);
      if (t.known) continue;
      const by = [...match.players.values()].some((p) => p.team === s.team && p.role === 'soldier' && p.alive && edge(p, s) <= W.notice.range);
      t.near = by ? t.near + dt : 0;
      if (t.near < W.notice.seconds) continue;
      t.known = true;
      t.foundAt = match.time;
      stats.found[s.team]++;
      if (match.teams[s.team].commander === null && rnd() < B.feedShare) { t.leave = true; stats.left[s.team]++; }
      match.toTeam(s.team, { t: 'alert', m: T.found, x: s.x, z: s.z });
      match.toTeam(s.team, { t: 'tap', k: 'found', sid: t.sid });
    }
  }

  return {
    id: 'wiretap',
    tick(dt) {
      for (const t of [...taps.values()]) {
        if (!match.structures.has(t.sid)) end(t);
        else if (match.time - t.since > W.life) { stats.expired++; end(t); }
      }
      if (taps.size) notice(dt);
      while (queue.length && queue[0].at <= match.time) { const q = queue.shift(); if (mine(q.team).length) hear(q.team, q.line); }
      if (match.time < jobAt || !match.production?.teamJobs) return;
      jobAt = match.time + 1;
      for (const team of [0, 1]) {
        const now = new Set(match.production.teamJobs(team).map((j) => `${j.sid}:${j.id}`));
        for (const k of now) if (!jobsSeen[team].has(k)) { const [sid, id] = k.split(':'); say(team, { k: 'train', id, st: match.structures.get(+sid)?.type }); }
        jobsSeen[team] = now;
      }
    },
    onOrder(team, order) {
      if (!order || !tapped(team) || aiLie(team, order) || lieUntil[team] > match.time) return; // a false order stands in for the real ones
      say(team, { k: 'order', kind: order.kind, x: r1(order.x), z: r1(order.z) });
    },
    onPlaced(s) { say(s.team, { k: 'build', id: s.type, x: r1(s.x), z: r1(s.z) }); },
    onMuster(team, x, z, phase) { if (phase === 'gather') say(team, { k: 'muster', x: r1(x), z: r1(z) }); },
    messages: {
      tap(p, msg) {
        if (p.role !== 'commander' || msg.op !== 'lie') return;
        const r = lie(p.team, msg);
        p.client?.send(r.error ? { t: 'err', m: r.error } : { t: 'note', m: T.lied });
      },
    },
    welcome: (p) => (p.role === 'spectator' ? undefined : { mine: mine(p.team).map((t) => t.sid), found: mine(1 - p.team).filter((t) => t.known).map((t) => t.sid), lines: lines[p.team] }),
  };
}
