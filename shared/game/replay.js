// Saved battles (DESIGN §17.24): recording a match as a spectator sees it, reading the file back, and playing it. No I/O and no DOM: the
// caller stores the lines (server/replays.js, tools/sim.mjs, client/src/replay-files.js) and gives playback its clock.
//
// The file is lines of JSON, gzipped by whoever stores it: a head, then [seconds, key, message] rows (key 1: a full state, a `welcome`), then
// { end: digest }. It holds messages, not inputs, so it still plays after the rules and numbers it was fought with have changed.

import { REPLAY, PLAYBACK } from './replay-data.js';
import { createDigest } from './match-digest.js';
import { TICK_RATE } from '../constants.js';

const ms = (v) => Math.round(v * 1000) / 1000;

/**
 * Records `match` from now to its end. `line(text)` gets every line; `done(digest)` is called once after the last, `failed()` instead when the
 * recording is given up. Returns { stop(): gives it up, digest }. Watching changes nothing in the match (Match.addObserver).
 */
export function recordMatch(match, { line, done, failed, meta = {} }, cfg = REPLAY) {
  const every = Math.max(1, Math.round(TICK_RATE / cfg.hz)), keyEvery = Math.round(cfg.keyEvery * cfg.hz);
  const digest = createDigest(match), start = match.time;
  let over = false, n = 0, kept = 0, st = new Map(), left = null;   // left: the newest snapshot, if it was left out
  const put = (msg, key = 0) => line(JSON.stringify([ms(match.time - start), key, msg]));
  const state = () => put({ ...match.observerWelcome(observer), spectator: { delay: 0, replay: true } }, 1);

  const observer = match.addObserver((msg) => {
    if (over || cfg.drop.includes(msg.t)) return;
    if (msg.t !== 'snap') {
      digest.see(msg);
      if (msg.t === 'end' && left) put({ ...left, st: [...st.values()] });   // the last blows
      put(msg);
      if (msg.t === 'end') finish();
      return;
    }
    for (const r of msg.st) st.set(r[0], r);        // structure changes are sent once: those of the snapshots left out go with the next one kept
    left = n++ % every ? msg : null;
    if (left) return;
    if (match.time - start > cfg.maxSeconds) { stop(); return; }
    digest.snap(msg);
    put({ ...msg, st: [...st.values()] });
    st = new Map();
    if (++kept % keyEvery === 0) state();
  });

  function finish() {
    over = true;
    const d = digest.result();
    line(JSON.stringify({ end: d }));
    match.removeClient(observer);
    done?.(d);
  }
  function stop() {
    if (over) return;
    over = true;
    match.removeClient(observer);
    failed?.();
  }
  line(JSON.stringify({ starfall: 'replay', format: cfg.format, size: match.soldiers, seed: match.seed, ...meta }));
  state();
  return { stop, get people() { return digest.people; }, get over() { return over; } };
}

/** Reads a recording's text. Throws an Error with a sentence for the player when it is not one. Rows are parsed when they are needed. */
export function readReplay(text) {
  const lines = text.split('\n').filter(Boolean);
  let head = null;
  try { head = JSON.parse(lines[0]); } catch { /* not ours */ }
  if (head?.starfall !== 'replay') throw new Error('That file is not a Starfall replay.');
  if (head.format !== REPLAY.format) throw new Error('That replay was made by another version of the game.');
  let digest = null;
  if (lines.at(-1).startsWith('{"end":')) digest = JSON.parse(lines.pop()).end;
  const rows = [];
  for (const l of lines.slice(1)) { const m = /^\[([\d.]+),([01]),/.exec(l); if (m) rows.push({ at: +m[1], key: m[2] === '1', line: l }); } // (a cut-off last line is skipped)
  if (!rows.some((r) => r.key)) throw new Error('That replay is empty.');
  return { head, digest, rows, length: rows.at(-1).at };
}
const messageOf = (row) => JSON.parse(row.line)[2];

// ---- between two kept snapshots

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
// Columns that are places (glide, x and z first) and angles; the others keep the earlier value. Rows start with their id.
const ROWS = { ps: { at: [1, 3, 2], turn: [4, 5] }, aliens: { at: [1, 3, 2], turn: [4] }, pets: { at: [3, 5, 4], turn: [6] }, workers: { at: [1, 2], turn: [] }, warband: { at: [2, 3], turn: [4] }, aims: { at: [], turn: [1] } };

/** The rows of `a` that are still there in `b`, part `k` (0..1) of the way. One that is only in `a` has fallen or left; its message says so. */
export function between(a = [], b = [], k, { at, turn }, teleport = PLAYBACK.teleport) {
  const next = new Map(b.map((r) => [r[0], r])), out = [];
  for (const r of a) {
    const q = next.get(r[0]);
    if (!q) continue;
    const o = r.slice();
    if (!at.length || Math.hypot(q[at[0]] - r[at[0]], q[at[1]] - r[at[1]]) <= teleport) {
      for (const c of at) o[c] = r[c] + (q[c] - r[c]) * k;
      for (const c of turn) o[c] = r[c] + wrap(q[c] - r[c]) * k;
    }
    out.push(o);
  }
  return out;
}
const PARTS = { aliens: ['a'], pets: ['p'], workers: ['w', 'e'], warband: ['w', 'e'] };
export function blendSnaps(a, b, k) {
  const sys = { ...a.sys };
  for (const [id, parts] of Object.entries(PARTS)) if (sys[id]) sys[id] = { ...sys[id], ...Object.fromEntries(parts.map((p) => [p, between(sys[id][p], b.sys?.[id]?.[p], k, ROWS[id])])) };
  return { ...a, time: a.time + (b.time - a.time) * k, ps: between(a.ps, b.ps, k, ROWS.ps), aims: between(a.aims, b.aims, k, ROWS.aims), sys };
}

// ---- playing

/**
 * Plays a recording read by readReplay into `emit(message)`. It starts with a `welcome`; every step() sends the events that have come up and one
 * snapshot for the moment reached, stamped with the viewer's own clock (`clock`, s) so that any speed draws as smoothly as a live match.
 */
export function createPlayback(replay, emit, cfg = PLAYBACK) {
  const { rows, length } = replay;
  let i = 0, pos = 0, speed = 1, playing = true, ended = false;
  let a = null, b = null, bAt = 0, aAt = 0, st = new Map();

  /** The next snapshot at or after row j, as { msg, at, j } or null. */
  function snapFrom(j) {
    for (; j < rows.length; j++) if (!rows[j].key && rows[j].line.includes('{"t":"snap"')) return { msg: messageOf(rows[j]), at: rows[j].at, j };
    return null;
  }
  let ahead = null;   // the snapshot after `a`

  function advance(to, quiet) {
    const skipped = new Set();
    for (; i < rows.length && rows[i].at <= to; i++) {
      if (rows[i].key) continue;                          // only a jump starts from one
      if (ahead && ahead.j === i) {
        a = ahead.msg; aAt = ahead.at;
        for (const r of a.st) st.set(r[0], r);
        ahead = snapFrom(i + 1);
        continue;
      }
      let msg = messageOf(rows[i]);
      if (quiet) {
        if (msg.t === 'proj') skipped.add(msg.id);
        if (cfg.momentary.includes(msg.t) || (msg.t === 'boom' && (msg.id == null || skipped.has(msg.id)))) continue;
        if (msg.t === 'sdel') msg = { ...msg, boom: false };
      }
      if (msg.t === 'end') { snapshot(rows[i].at); ended = true; playing = false; pos = rows[i].at; i++; emit(msg); return; }
      emit(msg);
    }
    pos = Math.min(to, length);
  }

  function snapshot(at) {
    if (!a) return;
    b = ahead?.msg ?? a; bAt = ahead?.at ?? aAt;
    const k = bAt > aAt ? Math.min(1, Math.max(0, (at - aAt) / (bAt - aAt))) : 0;
    emit({ ...blendSnaps(a, b, k), st: [...st.values()], clock: cfg.now ? cfg.now() : performance.now() / 1000 });
    st = new Map();
  }

  /** Goes to `t` seconds: forward a little by playing through, otherwise from the last full state before it (a new `welcome`). */
  function seek(t) {
    t = Math.max(0, Math.min(length - 0.5, t));
    if (ended || t < pos || t - pos > cfg.catchUp || !a) {
      let k = 0;
      for (let j = 0; j < rows.length && rows[j].at <= t; j++) if (rows[j].key) k = j;
      i = k + 1; pos = rows[k].at; a = null; ended = false; st = new Map();
      ahead = snapFrom(i);
      emit(messageOf(rows[k]));
    }
    advance(t, true);
    snapshot(pos);
  }

  return {
    seek,
    /** `dt` real seconds have passed. */
    step(dt) {
      if (!playing || ended) return;
      advance(pos + dt * speed, false);
      if (!ended) { snapshot(pos); if (pos >= length) { ended = true; playing = false; } }
    },
    get pos() { return pos; }, get length() { return length; }, get ended() { return ended; },
    get playing() { return playing; }, set playing(on) { playing = !!on && !ended; },
    get speed() { return speed; }, set speed(v) { if (cfg.speeds.includes(v)) speed = v; },
    /** One notch slower (-1) or faster (1). */
    notch(d) { speed = cfg.speeds[Math.max(0, Math.min(cfg.speeds.length - 1, cfg.speeds.indexOf(speed) + d))]; },
  };
}
