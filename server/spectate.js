// Spectators of one lobby entry (DESIGN §17.23): a delayed stream of the match, and who may no longer play in it.
//
// The tape records what a teamless observer of the match is sent (Match.addObserver), as text, stamped with the tape's own
// clock (one tick per simulated tick), plus a full state (a `welcome`) every few seconds. A spectator starts at the newest
// full state that is old enough and gets everything after it as it comes of age. The delay is applied here, on the
// server: a client never holds anything newer than it may see.
//
// A game is `guarded` from the moment a person takes a seat in it. Until then only bots play and there is nobody to
// protect, so the stream is live and leaves no lock. When a game becomes guarded the streams simply stand still until the
// delay has built up. Seeing anything of a guarded game locks the spectator (account and address) out of its seats.
//
// The tape outlives a game: when the default match restarts, the old game plays out and the next one follows it.

import { TICK_RATE } from '../shared/constants.js';
import { SPECTATE } from './lobby-data.js';
import { TokenBucket } from './limiter.js';

/**
 * @param {{ delay: number, addressLock?: boolean, max?: number, seated: (conn) => boolean, onRefused: (conn, code) => void }} o
 * delay: seconds. seated(conn): does this person hold a seat in the current game? onRefused: a watcher must go.
 */
export function createSpectators({ delay, addressLock = SPECTATE.addressLock, max = SPECTATE.perMatch, seated, onRefused }) {
  const D = Math.round(delay * TICK_RATE), KEY = Math.max(1, Math.round(SPECTATE.keyEvery * TICK_RATE));
  const watchers = new Set();   // conns; conn.watch = { seq: next item, started, game, waitSent }
  let items = [], base = 0;     // the tape; base = the sequence number of items[0]
  let clock = 0;
  let game = null;              // { match, observer, guarded, accounts, addrs }

  const raw = (conn, text) => (conn.sendRaw ? conn.sendRaw(text) : conn.send(JSON.parse(text)));
  const due = (it) => it.at <= clock - (it.game.guarded ? D : 0);
  const record = (msg, key = false) => items.push({ at: clock, text: JSON.stringify(msg), key, game }); // text now: messages hold live objects

  function keyframe() {
    record({ ...game.match.observerWelcome(game.observer), spectator: { delay: game.guarded ? D / TICK_RATE : 0 } }, true);
  }

  /** The tape turns to a new match (the first, or the next one after a restart). */
  function start(match) {
    if (game?.observer) game.match.removeClient(game.observer);
    game = { match, observer: null, guarded: false, accounts: new Set(), addrs: new Set() };
    if (max <= 0) return; // watching is off: record nothing
    game.observer = match.addObserver((msg) => record(msg));
    keyframe();
  }

  /** Index of the newest full state that may be seen, or -1. (A live bots-only game may follow the undelivered end of a guarded one.) */
  function newestDue() {
    for (let i = items.length - 1; i >= 0; i--) if (items[i].key && due(items[i])) return i;
    return -1;
  }

  /** Drops what nobody can need: everything before the newest full state that is due, unless a watcher has not got it yet. */
  function trim() {
    let keep = Math.max(0, newestDue());
    for (const c of watchers) if (c.watch.started) keep = Math.min(keep, c.watch.seq - base);
    if (keep > 0) { items.splice(0, keep); base += keep; }
  }

  /** Seconds until a watcher who has nothing to see yet gets their first full state. */
  function wait() {
    const next = items.find((it) => it.key);
    return Math.max(0, Math.ceil((next.at + (next.game.guarded ? D : 0) - clock) / TICK_RATE));
  }

  /** May this watcher see an item of game g? Locks them out of its seats when it matters; false = they must go. */
  function admit(conn, g) {
    const w = conn.watch;
    if (!g.guarded || w.locked === g) return true;
    if (g === game && seated(conn)) return false; // took a seat in another window meanwhile
    w.locked = g;
    if (conn.account?.id != null) g.accounts.add(conn.account.id);
    if (conn.addr) g.addrs.add(conn.addr);
    return true;
  }

  function deliver(conn) {
    const w = conn.watch;
    if (!w.started) {
      const at = newestDue();
      if (at < 0) {
        if (!w.waitSent) { w.waitSent = true; conn.send({ t: 'lobby', k: 'wait', s: wait() }); }
        return;
      }
      w.started = true;
      w.seq = base + at;
    }
    for (; w.seq - base < items.length; w.seq++) {
      const it = items[w.seq - base];
      if (!due(it)) return;
      if (it.key && w.game === it.game) continue; // a full state is for those who start there
      if (!admit(conn, it.game)) { onRefused(conn, 'playing'); return; }
      w.game = it.game;
      raw(conn, it.text);
    }
  }

  return {
    start,
    get size() { return watchers.size; },
    get delay() { return D / TICK_RATE; },
    get guarded() { return !!game?.guarded; },
    /** Items on the tape (tests, stats). */
    get length() { return items.length; },
    /** Why this person may not watch now, or null. */
    refusal(conn) {
      if (max <= 0) return 'nowatch';
      if (game.guarded && seated(conn)) return 'playing';
      return watchers.size >= max ? 'crowded' : null;
    },
    /** `name`: what they call themselves in the chat. */
    add(conn, name = '') { conn.watch = { seq: 0, started: false, game: null, locked: null, waitSent: false, name, chat: new TokenBucket(SPECTATE.chatBurst, SPECTATE.chatPerSec) }; watchers.add(conn); },
    /**
     * A spectator says something to everybody: the players and the other spectators get it at once, marked as a spectator's. What the
     * players answer comes with the picture, so late; that is what keeps the live battle out of a spectator's hands.
     */
    say(conn, text) {
      const w = conn.watch;
      if (!w?.started) return;
      if (!w.chat.take()) { conn.send({ t: 'sys', m: SPECTATE.chatSlow }); return; }
      const out = game.match.spectatorChat(w.name, text);
      if (out) for (const c of watchers) if (c.watch.started) c.send(out);
    },
    /** Sends a watcher what is due already, so nobody waits for the next tick to see something. */
    begin: deliver,
    remove(conn) { watchers.delete(conn); conn.watch = null; },
    list: () => [...watchers],
    /** A person takes a seat in the current game: from here on it is guarded. */
    guard() {
      if (!game || game.guarded) return;
      game.guarded = true;
      for (const c of watchers) if (c.watch.started && D > 0) c.send({ t: 'lobby', k: 'hold', s: Math.round(D / TICK_RATE) });
    },
    /** Has this person seen the current game while people played in it? Then they may not take a seat in it. */
    locked(conn) {
      if (!game) return false;
      return (conn.account?.id != null && game.accounts.has(conn.account.id)) || (addressLock && !!conn.addr && game.addrs.has(conn.addr));
    },
    /** After every tick of the match. */
    tick() {
      if (!game?.observer) return;
      clock++;
      if (clock % KEY === 0) { keyframe(); trim(); }
      for (const c of [...watchers]) deliver(c);
    },
  };
}
