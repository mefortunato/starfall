// The lobby (P5.2): many Matches in one process. It owns the registry (create, list, join, leave, close), the settings
// validation, the seat rules and the one tick scheduler. It knows nothing about sockets: app.js hands it connection
// objects { send(msg), addr, account, join, bucket... } and the lobby sets conn.entry and conn.client.
//
// Guarantees: every field of a create request is validated against server/lobby-data.js; a connection is in at most one
// match and its messages only reach that match; list rows carry no addresses, accounts or player names; matches are
// bounded (LOBBY.maxMatches, per-address creation limits) and the server says `busy` instead of degrading.
// Protocol (docs/ARCHITECTURE.md): client `lobby { op: 'list' | 'create' | 'join' | 'watch' | 'leave' }`, server `lobby { k }`.

import { randomBytes, randomInt } from 'node:crypto';
import { TICK_RATE } from '../shared/constants.js';
import { Match } from '../shared/game/match.js';
import { TokenBucket, RateTable } from './limiter.js';
import { createSpectators } from './spectate.js';
import { createModeration } from './moderation.js';
import { MODERATION_TEXT } from '../shared/moderation-data.js';
import { PARTY } from './account-data.js';
import { SETTING_OPTIONS, CREATOR_FIELDS, SIZE, SETTING_DEFAULTS, RETIRED_SETTINGS, NAME, LOBBY, SPECTATE, LOBBY_TEXT, DRAIN_TEXT } from './lobby-data.js';

const DT = 1 / TICK_RATE;
const ID = /^[a-z0-9]{1,12}$/;
export const MAIN_ID = 'main';

/** Name from a request: printable text, trimmed, capped; '' when nothing usable is left. */
export function cleanName(s, max = NAME.max) {
  if (typeof s !== 'string') return '';
  let out = '';
  for (const ch of s) {
    const c = ch.codePointAt(0);
    const bad = c < 32 || (c >= 0x7f && c <= 0x9f) || (c >= 0x200b && c <= 0x200f) || (c >= 0x2028 && c <= 0x202f) || (c >= 0x2060 && c <= 0x206f) || c === 0xfeff;
    out += bad ? ' ' : ch;
  }
  return out.replace(/\s+/g, ' ').trim().slice(0, max);
}

const own = (o, k) => Object.hasOwn(o, k);

/**
 * Validates a create request's settings. Missing keys take the defaults; an unknown key or value is refused (never
 * silently changed). Returns { ok: true, settings } with public ids, or { ok: false, field }.
 */
export function validateSettings(input) {
  if (input === undefined || input === null) input = {};
  if (typeof input !== 'object' || Array.isArray(input)) return { ok: false, field: 'settings' };
  for (const k of Object.keys(input)) if (!own(SETTING_DEFAULTS, k) && !RETIRED_SETTINGS.includes(k)) return { ok: false, field: k };
  const s = { ...SETTING_DEFAULTS };
  for (const k of ['budget', 'skill', 'pressure', 'fields', 'map']) {
    if (input[k] === undefined) continue;
    const v = input[k];
    if (typeof v !== 'string' && typeof v !== 'number') return { ok: false, field: k };
    const id = String(v);
    if (!own(SETTING_OPTIONS[k], id) || (k === 'fields' && !CREATOR_FIELDS.includes(id))) return { ok: false, field: k };
    s[k] = id;
  }
  if (input.size !== undefined) {
    const n = input.size;
    if (typeof n !== 'number' || !Number.isInteger(n) || n < SIZE.min || n > SIZE.max) return { ok: false, field: 'size' };
    s.size = n;
  }
  return { ok: true, settings: s };
}

/** What `new Match` gets for a public settings object. */
export function matchArgs(s) {
  return {
    soldiers: s.size,
    skill: SETTING_OPTIONS.skill[s.skill],
    settings: {
      gearBudget: SETTING_OPTIONS.budget[s.budget], fields: SETTING_OPTIONS.fields[s.fields],
      pressure: SETTING_OPTIONS.pressure[s.pressure], map: SETTING_OPTIONS.map[s.map],
    },
  };
}

const nearest = (table, v) => Object.keys(table).reduce((a, b) => (Math.abs(table[b] - v) < Math.abs(table[a] - v) ? b : a));

/** The default public match's settings from the server config (the one-click ?online flow), as public ids plus raw Match args. */
export function defaultMatchSettings(cfg, map = SETTING_DEFAULTS.map) {
  const budgetId = own(SETTING_OPTIONS.budget, String(cfg.budget)) ? String(cfg.budget) : 'fresh';
  const s = {
    budget: budgetId, size: cfg.soldiers, skill: nearest(SETTING_OPTIONS.skill, cfg.skill), fields: 'auto',
    pressure: own(SETTING_OPTIONS.pressure, String(cfg.pressure)) ? String(cfg.pressure) : 'normal',
    map,
  };
  const args = matchArgs(s);
  args.skill = cfg.skill; // the exact number, not the nearest preset
  return { settings: s, args };
}

/**
 * @param {{ cfg: object, log?: object, now?: () => number }} o
 * cfg fields used: seed, soldiers, skill, budget, pressure, maxMatches, restartDelay, guestCreate,
 * perAddressMatches, emptyCloseSeconds, endedCloseSeconds, createBurst, createPerMin, tickBudgetMs, maxOwedTicks.
 */
export function createLobby({ cfg, log = { matchStart() {}, matchEnd() {}, error() {}, event() {} }, now = () => performance.now(), outcomes: outcomes0 = null, replays = null, reports = null }) {
  let outcomes = outcomes0; // P5.3 (server/outcome.js): with it matches run the end-of-match draft and persist results; without it they never do
  let career = null; // server/career.js (with a database): match history
  let friends = null; // server/friends.js (with a database): "Add friend" on the in-match players panel
  let parties = null; // server/party.js (with a database): party members are seated together
  let stopping = false; // the server is going down: nobody who drops now has walked out of a match
  let draining = false; // an update is waiting (drain): matches being played finish, nothing new starts
  const entries = new Map();
  const moderation = createModeration({ store: reports, log });
  const createRate = new RateTable(cfg.createBurst ?? LOBBY.createBurst, (cfg.createPerMin ?? LOBBY.createPerMin) / 60);
  const maxMatches = Math.max(1, cfg.maxMatches ?? LOBBY.maxMatches);
  const tickBudget = cfg.tickBudgetMs ?? LOBBY.tickBudgetMs;
  const maxOwed = cfg.maxOwedTicks ?? LOBBY.maxOwedTicks;
  let main = null, mainSeed = cfg.seed >>> 0, pass = 0;
  // The public match's map: one fixed by ONLINE_MAP, else the maps take turns, one game each, from `firstMap`.
  const maps = Object.keys(SETTING_OPTIONS.map);
  const fixedMap = maps.includes(cfg.onlineMap) ? cfg.onlineMap : null;
  let mainMap = fixedMap ?? (maps.includes(cfg.firstMap) ? cfg.firstMap : SETTING_DEFAULTS.map);
  const stats = { passes: 0, ticks: 0, skipped: 0, passMs: 0, passMsMax: 0, tickMsMax: 0 };
  const wall = () => Date.now();

  const err = (conn, code, extra = {}) => {
    conn.send({ t: 'lobby', k: 'err', code, m: LOBBY_TEXT[code] || LOBBY_TEXT.bad, ...extra });
    return { ok: false, code, ...extra };
  };

  function newId() {
    for (let i = 0; i < 20; i++) {
      const id = randomBytes(4).toString('hex').slice(0, 6);
      if (!entries.has(id) && id !== MAIN_ID) return id;
    }
    return randomBytes(6).toString('hex');
  }

  function makeMatch(entry) {
    log.matchStart?.({ seed: entry.seed, soldiers: entry.args.soldiers, skill: entry.args.skill });
    const m = new Match({ seed: entry.seed, soldiers: entry.args.soldiers, skill: entry.args.skill, log: () => {}, settings: { ...entry.args.settings, draft: Boolean(outcomes) } });
    m.reported = false;
    entry.matchId = randomBytes(8).toString('hex'); // one id per game: results are written once per match and account
    entry.seats = new Map();                         // player id -> { account | null, bring: [stash uids] }
    entry.settle = null;
    entry.recorded = false;
    entry.overAt = null;
    entry.spectators ??= createSpectators({
      delay: cfg.spectateDelay ?? SPECTATE.delay, max: cfg.maxSpectators ?? SPECTATE.perMatch, addressLock: cfg.spectateAddressLock ?? SPECTATE.addressLock,
      seated: (conn) => seatedIn(entry, conn), onRefused: (conn, code) => { detach(conn); err(conn, code); },
    });
    entry.spectators.start(m);
    entry.recording?.stop();
    entry.recording = replays?.record(m, { name: entry.name }) ?? null; // server/replays.js: kept once it has ended
    return m;
  }

  function addEntry({ id, name, settings, args, seed, owner, isMain }) {
    const entry = {
      id, name, settings, args, seed, owner, isMain, createdAt: wall(), conns: new Set(), emptySince: wall(), endedAt: null,
      owed: 0, lastPass: 0, tickMs: 0, match: null, closed: false, matchId: null, seats: null, settle: null, overAt: null,
      hostConn: null, mod: null,
    };
    entry.mod = moderation.room(entry);
    entry.match = makeMatch(entry);
    entries.set(id, entry);
    return entry;
  }

  /** The default public match (created on first need; it is never closed, only restarted when it ends). */
  function ensureMain() {
    if (main && !main.closed) return main;
    const d = defaultMatchSettings(cfg, mainMap);
    main = addEntry({ id: MAIN_ID, name: 'Public match', settings: d.settings, args: d.args, seed: mainSeed, owner: null, isMain: true });
    return main;
  }

  const humans = (e) => { let n = 0; for (const p of e.match.players.values()) if (!p.bot) n++; return n; };
  const seatsOf = (e) => e.settings.size * 2;
  const stateOf = (e) => (e.match.over ? 'ended' : e.conns.size ? 'playing' : 'waiting');
  /** Does this person hold a seat in the entry's game: over this connection, their account, or (guests) their address? */
  const seatedIn = (e, conn) => {
    for (const c of e.conns) {
      if (!c.client?.player) continue;
      if (c === conn || (conn.account?.id != null && c.account?.id === conn.account.id) || ((cfg.spectateAddressLock ?? SPECTATE.addressLock) && conn.addr && c.addr === conn.addr)) return true;
    }
    return false;
  };

  function publicRow(e) {
    return {
      id: e.id, name: e.name, main: e.isMain, settings: { ...e.settings }, players: humans(e), connected: e.conns.size, seats: seatsOf(e),
      state: stateOf(e), age: Math.round((wall() - e.createdAt) / 1000), time: Math.round(e.match.time), watching: e.spectators.size,
    };
  }

  /** A battle people are still in: not over, and somebody is seated (or they all dropped within the rejoin grace). */
  function playing(e, t = wall()) {
    if (e.closed || e.match.over || !e.seats.size) return false;
    if ([...e.conns].some((c) => c.client?.player)) return true;
    return e.emptySince !== null && t - e.emptySince < (cfg.emptyCloseSeconds ?? LOBBY.emptyCloseSeconds) * 1000;
  }

  const tell = (e, m) => { for (const c of [...e.conns, ...e.spectators.list()]) c.send({ t: 'sys', m }); };

  /**
   * How many matches a restart would still cut short: battles being played, and finished ones whose people have not had their
   * end screen (the draft, its saving, and then as long as a finished match stays open).
   */
  function busy(t = wall()) {
    let n = 0;
    for (const e of entries.values()) {
      if (e.closed || !e.seats.size) continue;
      if (!e.match.over) { if (playing(e, t)) n++; continue; }
      const seated = [...e.conns].some((c) => c.client?.player);
      if (!seated && e.match.draft?.on && !e.settle) settleOnClose(e); // nobody left to draft: save it now
      if (e.settle ? e.endedAt === null : seated && e.match.draft?.on && e.endedAt === null) n++;
      else if (seated && e.endedAt !== null && t - e.endedAt < (cfg.endedCloseSeconds ?? LOBBY.endedCloseSeconds) * 1000) n++;
    }
    return n;
  }

  /** An update is waiting: from now on no match is created or restarted, and only a battle being played can be joined. */
  function drain() {
    if (draining) return;
    draining = true;
    for (const e of entries.values()) if (playing(e)) tell(e, DRAIN_TEXT.waiting);
  }

  function attach(conn, e, announce = true) {
    conn.entry = e;
    conn.admitted = draining ? e.matchId : null; // let in during a drain: the join that follows is good
    conn.client = e.match.addClient(conn.send);
    e.conns.add(conn);
    e.emptySince = null;
    e.mod.enter(conn);
    if (announce) conn.send({ t: 'lobby', k: 'joined', ...publicRow(e) }); // the one-click flow stays silent: its first message is `welcome`, as before
  }

  function logAimFlags(e) {
    const rep = e?.match?.aim?.report?.();
    if (!rep) return;
    e.aimFlagged ??= new Set();
    for (const q of rep.players) {
      if (!q.flagged || e.aimFlagged.has(q.id)) continue;
      e.aimFlagged.add(q.id);
      const accuracy = q.shots ? Math.round((q.hits / q.shots) * 1000) / 1000 : 0;
      const headRate = q.hits ? Math.round((q.heads / q.hits) * 1000) / 1000 : 0;
      log.aimFlag?.({ seed: e.seed, id: q.id, shots: q.shots, hits: q.hits, heads: q.heads, rejected: q.rejected, accuracy, headRate });
    }
  }

  function detach(conn) {
    const e = conn.entry;
    if (!e) return null;
    e.mod.leave(conn);
    if (conn.watch) { e.spectators.remove(conn); conn.entry = null; return e; }
    logAimFlags(e);
    const pid = conn.client?.player?.id;
    if (e.match.over) recordEnd(e); // nobody who saw the end is missed
    else if (!stopping && !e.recorded && !e.seats.get(pid)?.removed) career?.record(e, e.seats.get(pid), conn.client?.player, 'left');
    try { e.match.removeClient(conn.client); } catch (x) { log.error?.('leave', x); }
    e.conns.delete(conn);
    if (!e.conns.size) e.emptySince = wall();
    conn.entry = null; conn.client = null; conn.join = null;
    return e;
  }

  /** Match history for everybody still seated: once the match is over, or (with `outcome`) when it is given up before that. */
  function recordEnd(e, outcome) {
    if (!career || e.recorded) return;
    e.recorded = true;
    for (const [pid, seat] of e.seats) career.record(e, seat, e.match.players.get(pid), e.match.over ? undefined : outcome);
  }

  /** Closes an entry: everybody still in it is told and put back outside any match. */
  function close(e, why) {
    if (e.closed) return;
    e.closed = true;
    e.recording?.stop(); // (an unfinished battle is not kept)
    if (why === 'closed') stopping = true;
    if (why !== 'closed') settleOnClose(e); // a server shutdown ('closed') saves nothing: gear brought is never lost to a restart
    for (const conn of [...e.conns, ...e.spectators.list()]) {
      detach(conn);
      conn.send({ t: 'lobby', k: 'left', id: e.id, why });
    }
    entries.delete(e.id);
    if (e === main) main = null;
  }

  function canJoin(e, conn) {
    if (e.closed) return 'closed';
    if (draining && !playing(e)) return 'updating';
    if (e.mod.banned(conn)) return 'kicked';
    if (e.spectators.locked(conn)) return 'watched';
    if (e.conns.size >= seatsOf(e) + 2) return 'full'; // every soldier seat and both commander seats
    return null;
  }

  const ownerKey = (conn) => ({ addr: conn.addr || '', account: conn.account?.id ?? null });

  function create(conn, msg) {
    if (conn.entry) return err(conn, 'busyself');
    if (draining) return err(conn, 'updating');
    if (!conn.account && !(cfg.guestCreate ?? LOBBY.guestCreate)) return err(conn, 'guest');
    const v = validateSettings(msg.settings);
    if (!v.ok) return err(conn, 'invalid', { field: v.field });
    if (msg.name !== undefined && typeof msg.name !== 'string') return err(conn, 'invalid', { field: 'name' });
    if (!createRate.take(conn.addr || '?')) return err(conn, 'rate');
    if (entries.size >= maxMatches) return err(conn, 'busy');
    const o = ownerKey(conn);
    let mine = 0;
    for (const e of entries.values()) if (e.owner && ((o.addr && e.owner.addr === o.addr) || (o.account !== null && e.owner.account === o.account))) mine++;
    if (mine >= (cfg.perAddressMatches ?? LOBBY.perAddressMatches)) return err(conn, 'limit');
    const name = cleanName(msg.name) || `${NAME.fallback} ${newId().slice(0, 3)}`;
    const e = addEntry({ id: newId(), name, settings: v.settings, args: matchArgs(v.settings), seed: randomInt(1, 2 ** 31), owner: o, isMain: false });
    e.hostConn = conn;
    attach(conn, e);
    return { ok: true, entry: e };
  }

  function join(conn, msg) {
    if (conn.entry) return err(conn, 'busyself');
    const id = typeof msg.id === 'string' ? msg.id.toLowerCase() : '';
    if (!ID.test(id)) return err(conn, 'unknown');
    const e = entries.get(id);
    if (!e) return err(conn, 'unknown');
    const no = canJoin(e, conn);
    if (no) return err(conn, no);
    attach(conn, e);
    return { ok: true, entry: e };
  }

  /** Watch a match without a seat: a delayed stream (spectate.js). `id` defaults to the public match. */
  function watch(conn, msg) {
    if (conn.entry) return err(conn, 'busyself');
    const id = msg.id === undefined ? MAIN_ID : typeof msg.id === 'string' ? msg.id.toLowerCase() : '';
    const e = id === MAIN_ID ? ensureMain() : ID.test(id) ? entries.get(id) : null;
    if (!e) return err(conn, 'unknown');
    const no = e.closed ? 'closed' : e.mod.banned(conn) ? 'kicked' : e.spectators.refusal(conn);
    if (no) return err(conn, no);
    conn.entry = e;
    e.spectators.add(conn, cleanName(msg.name, 16));
    e.mod.enter(conn);
    conn.send({ t: 'lobby', k: 'watching', ...publicRow(e), delay: e.spectators.guarded ? e.spectators.delay : 0 });
    e.spectators.begin(conn);
    return { ok: true, entry: e };
  }

  /** The one-click flow: a plain `join` with no lobby op lands in the default public match. */
  function quickJoin(conn) {
    if (conn.entry) return { ok: true, entry: conn.entry };
    const e = ensureMain();
    const no = canJoin(e, conn);
    if (no) return err(conn, no);
    attach(conn, e, false);
    return { ok: true, entry: e };
  }

  function leave(conn) {
    const e = detach(conn);
    conn.send({ t: 'lobby', k: 'left', id: e?.id ?? null, why: 'leave' });
    return { ok: true };
  }

  const list = () => [...entries.values()].filter((e) => !e.closed).sort((a, b) => Number(b.isMain) - Number(a.isMain) || a.createdAt - b.createdAt).slice(0, LOBBY.listMax).map(publicRow);

  /** Takes a person out of a match for good (a host's kick or a passed vote). Brought gear stays theirs. */
  function remove(e, q, why = MODERATION_TEXT.kicked) {
    const c = q.conn;
    if (c?.entry === e) {
      const p = c.client?.player;
      const seat = p && e.seats.get(p.id);
      if (seat) seat.removed = true; // nor does a vote put a "left" on their career page: they did not walk out
      if (p) e.match.draft?.spare?.(p);
      detach(c);
      c.send({ t: 'lobby', k: 'left', id: e.id, why: 'kicked', m: why });
    }
    const note = { t: 'sys', m: MODERATION_TEXT.removed(q.name) };
    for (const o of [...e.conns, ...e.spectators.list()]) o.send(note);
  }

  /** Their account was just banned: out of the match they are in (and, as with a kick, not back to it), signed out here. */
  function ban(conn) {
    const e = conn.entry;
    if (e) {
      e.mod.ban(conn);
      const q = e.mod.enter(conn);
      remove(e, q, MODERATION_TEXT.banned);
    }
    conn.account = null;
  }

  /** `social { op: 'people' | 'report' | 'kick' }` from somebody who is in a match (seated or watching). */
  function social(conn, msg) {
    const e = conn.entry;
    if (!e || (!conn.watch && !conn.client?.player)) return false;
    const say = (ok, m) => conn.send({ t: 'social', k: 'result', ok, m });
    if (!e.mod.allow(conn)) { say(false, MODERATION_TEXT.rate); return false; }
    if (msg.op === 'report') {
      const r = e.mod.report(conn, msg);
      say(r.ok, r.m);
    } else if (msg.op === 'kick') {
      const r = e.mod.kick(conn, msg);
      if (!r.ok) say(false, r.m);
      else if (r.remove) remove(e, r.remove);
      else if (r.notice) for (const o of e.conns) o.send({ t: 'sys', m: r.notice });
    } else if (msg.op === 'friend') {
      const other = e.mod.accountOf(msg.sid);
      if (!friends || !conn.account || !other) return false;
      friends.addId(conn.account.id, other).then((r) => say(r.ok, r.m), (x) => { log.error?.('friend', x); say(false, LOBBY_TEXT.bad); });
      return true;
    } else if (msg.op !== 'people') return false;
    if (conn.entry === e) conn.send(e.mod.view(conn));
    return true;
  }

  /** Handles one `lobby` message. Lobby messages have their own, smaller rate limit (conn.lobbyBucket). */
  function handle(conn, msg) {
    conn.lobbyBucket ??= new TokenBucket(cfg.lobbyBurst ?? LOBBY.messageBurst, cfg.lobbyPerSec ?? LOBBY.messagesPerSec);
    if (!conn.lobbyBucket.take()) return err(conn, 'rate');
    switch (msg.op) {
      case 'list': conn.send({ t: 'lobby', k: 'list', matches: list(), max: maxMatches }); return { ok: true };
      case 'create': return create(conn, msg);
      case 'join': return join(conn, msg);
      case 'watch': return watch(conn, msg);
      case 'leave': return leave(conn);
      default: return err(conn, 'bad');
    }
  }

  /**
   * A game message from a connection. `join` is the seat rule: an entry is found (the default match when none was named),
   * the human limit per team is enforced and a team that is full sends the player to the other one. Everything else goes to
   * the connection's own match, and only to it. Returns false when the message was refused.
   */
  function route(conn, msg, bring = null) {
    if (msg.t === 'social') return social(conn, msg);
    if (conn.watch) { // a spectator only watches and talks: to play they leave first, and then the lock decides
      if (msg.t === 'chat') { conn.entry.mod.said(conn, msg.m); conn.entry.spectators.say(conn, msg.m); }
      else if (msg.t === 'ping') conn.send({ t: 'pong', c: msg.c });
      else if (msg.t === 'join') err(conn, 'busyself');
      return false;
    }
    if (msg.t === 'join') {
      if (!conn.entry && !quickJoin(conn).ok) return false;
      const e = conn.entry;
      const ids = (bring ?? []).map((b) => b.suid);
      if (e.mod.banned(conn)) { outcomes?.release(ids, e.matchId); err(conn, 'kicked'); detach(conn); return false; } // (the account is only known by now)
      if (e.spectators.locked(conn)) { outcomes?.release(ids, e.matchId); err(conn, 'watched'); detach(conn); return false; } // checked here too: they may have signed in, or watched in another window, since they came in
      if (e.match.over || e.settle || e.closed) { outcomes?.release(ids, e.matchId); err(conn, 'closed'); detach(conn); return false; }
      if (draining && conn.admitted !== e.matchId && !playing(e)) { outcomes?.release(ids, e.matchId); err(conn, 'updating'); detach(conn); return false; }
      if (conn.account?.id && [...e.seats.values()].some((s) => s.account === conn.account.id)) { outcomes?.release(ids, e.matchId); err(conn, 'busyself'); detach(conn); return false; }
      const place = seatFor(e, msg, conn);
      if (!place) { outcomes?.release(ids, e.matchId); err(conn, 'full'); detach(conn); return false; }
      conn.join = { t: 'join', name: msg.name, race: msg.race, team: place.team, role: place.role, loadout: msg.loadout, profession: msg.profession, deploy: msg.deploy, look: msg.look, cosmetics: conn.cosmetics ?? undefined };
      const { bring: _ignored, ...clean } = msg; // a client's own `bring` never reaches the match: only what prepareBring validated does
      try {
        e.match.message(conn.client, { ...clean, cosmetics: conn.cosmetics ?? undefined, team: place.team, role: place.role, ...(bring?.length ? { bring } : {}) });
      } catch (x) {
        outcomes?.release(ids, e.matchId);
        throw x;
      }
      const pid = conn.client?.player?.id;
      if (pid !== undefined) seatWithParty(e, conn);
      if (pid !== undefined) { e.mod.enter(conn); e.spectators.guard(); e.seats.set(pid, { account: conn.account?.id ?? null, bring: ids, joined: e.match.time }); outcomes?.remember(conn.account?.id ?? null, ids); if (draining) conn.send({ t: 'sys', m: DRAIN_TEXT.waiting }); } // P5.5: the newest loadout preset
      else outcomes?.release(ids, e.matchId);
      return true;
    }
    if (!conn.entry) {
      if (msg.t === 'ping') conn.send({ t: 'pong', c: msg.c });
      return false;
    }
    if (msg.t === 'chat' && conn.client?.player) conn.entry.mod.said(conn, msg.m);
    conn.entry.match.message(conn.client, msg);
    return true;
  }

  /**
   * A `join` that asks to bring stash items (P5.3): reads the stash, checks the items against the match's budget and commits
   * them. Async (a database read); app.js awaits it before route(). Returns { ok: true, items } or { ok: false } (the client got
   * a lobby `err` with code `bring`). A join with nothing to bring answers { ok: true, items: [] } without touching the database.
   */
  async function prepareBring(conn, msg) {
    if (msg.t !== 'join' || msg.bring === undefined || msg.bring === null || (Array.isArray(msg.bring) && !msg.bring.length)) return { ok: true, items: [] };
    if (conn.watch) return err(conn, 'busyself');
    if (!conn.entry && !quickJoin(conn).ok) return { ok: false };
    const e = conn.entry;
    if (e.match.over || e.settle || e.closed) return err(conn, 'bring', { m: 'This match has already ended.' });
    if (!outcomes) return err(conn, 'bring', { m: 'Gear can only be brought to matches on a server with accounts.' });
    const budget = SETTING_OPTIONS.budget[e.settings.budget];
    const matchId = e.matchId;
    let r;
    try { r = await outcomes.checkBring(conn.account?.id ?? null, msg.bring, { budget, matchId }); } catch (x) { log.error?.('bring', x); r = { ok: false, m: LOBBY_TEXT.bad }; }
    if (!r.ok) return err(conn, 'bring', { m: r.m });
    if (conn.entry !== e || e.closed || e.matchId !== matchId || e.match.over || e.settle) { outcomes.release(r.items.map((i) => i.suid), matchId); return { ok: false }; } // left or restarted while we waited
    return { ok: true, items: r.items };
  }

  /** A seated person of this party in the entry, other than `conn`: their player, or null. */
  const mateIn = (e, party, conn) => {
    for (const c of e.conns) if (c !== conn && c.client?.player && c.account && party.members.includes(c.account.id)) return c.client.player;
    return null;
  };

  /** Soldier seats per team kept for members of parties (other than `mine`) who have not sat down beside their own yet. */
  function heldSeats(e, mine) {
    const held = [0, 0], counted = new Set(mine ? [mine.id] : []);
    for (const c of e.conns) {
      const party = c.client?.player && c.account ? parties?.of(c.account.id) : null;
      if (!party || counted.has(party.id)) continue;
      counted.add(party.id);
      if (!(e.holds?.get(party.id) > wall())) continue;
      const here = new Set();
      for (const o of e.conns) if (o.client?.player && o.account && party.members.includes(o.account.id)) here.add(o.account.id);
      held[c.client.player.team] += party.members.length - here.size;
    }
    return held;
  }

  /**
   * Team and role for a joining person: the asked team when it has a free human soldier seat, else the other, else null (full).
   * A party member goes to their party's side whatever they asked for, and seats beside a party are kept for a while.
   */
  function seatFor(e, msg, conn) {
    const size = e.settings.size;
    const soldiers = [0, 0];
    for (const p of e.match.players.values()) if (!p.bot && p.role === 'soldier') soldiers[p.team]++;
    const commanderFree = (t) => e.match.teams[t].commander === null;
    const party = conn.account ? parties?.of(conn.account.id) : null;
    const mate = party ? mateIn(e, party, conn) : null;
    const wantsTeam = mate ? mate.team : msg.team === 0 || msg.team === 1 ? msg.team : null;
    const held = heldSeats(e, party);
    const taken = (t) => soldiers[t] + held[t];
    const order = wantsTeam === null ? (taken(0) <= taken(1) ? [0, 1] : [1, 0]) : [wantsTeam, 1 - wantsTeam];
    for (const spare of [held, [0, 0]]) { // kept seats give way rather than turn somebody away
      for (const t of order) {
        if (msg.role === 'commander' && commanderFree(t)) return { team: t, role: 'commander' };
        if (soldiers[t] + spare[t] < size) return { team: wantsTeam === null && taken(0) === taken(1) ? null : t, role: 'soldier' }; // a tie: the Match picks (seeded)
      }
    }
    return null;
  }

  /** A party member has just sat down: keep seats for the rest, join a mate's squad, and remember the side for a restart. */
  function seatWithParty(e, conn) {
    const party = conn.account ? parties?.of(conn.account.id) : null;
    if (!party) return;
    const p = conn.client.player, mate = mateIn(e, party, conn);
    conn.join.team = p.team; // the next public battle seats them on the same side again
    e.holds ??= new Map();
    if (!mate) { e.holds.set(party.id, wall() + PARTY.seatHoldMs); return; }
    if (mate.team !== p.team) { conn.send({ t: 'sys', m: PARTY.splitText }); return; }
    const squad = e.match.squads?.of(mate);
    if (squad !== null && squad !== undefined) e.match.squads.join(p, squad);
  }

  /** The connection went away. */
  function drop(conn) { detach(conn); }

  // ------------------------------------------------------------ scheduler
  function restartMain(e) {
    if (e.matchId) outcomes?.releaseMatch?.(e.matchId);
    mainSeed = (mainSeed + 1) >>> 0;
    e.seed = mainSeed;
    if (!fixedMap) mainMap = maps[(maps.indexOf(mainMap) + 1) % maps.length];
    ({ settings: e.settings, args: e.args } = defaultMatchSettings(cfg, mainMap));
    e.endedAt = null;
    e.aimFlagged = new Set();
    e.holds = null;
    e.match = makeMatch(e); // a new matchId and seats: the next game's gear is a fresh request
    for (const c of e.conns) {
      c.client = e.match.addClient(c.send);
      try { if (c.join) e.match.message(c.client, c.join); } catch (x) { log.error?.('rejoin', x); } // one bad join must not take the process down
      const pid = c.client?.player?.id;
      if (pid !== undefined) { e.spectators.guard(); e.seats.set(pid, { account: c.account?.id ?? null, bring: [], joined: 0 }); }
    }
  }

  /**
   * One scheduler pass (call it TICK_RATE times a second). Every match somebody is connected to (or watches) is owed one tick; they run
   * most-owed first (ties: least recently run) until the pass budget is spent. A match that does not fit owes the tick to the
   * next pass, and a debt past maxOwedTicks is dropped, so a crowded server slows every match a little instead of letting one
   * starve or bursting to catch up. Also the end-of-match bookkeeping and garbage collection.
   */
  function step() {
    const t0 = now();
    pass++;
    const active = [];
    for (const e of entries.values()) if (e.conns.size || e.spectators.size) { e.owed = Math.min(maxOwed, e.owed + 1); active.push(e); }
    active.sort((a, b) => b.owed - a.owed || a.lastPass - b.lastPass);
    for (let i = 0; i < active.length; i++) {
      const e = active[i];
      if (i > 0 && now() - t0 >= tickBudget) { stats.skipped += active.length - i; break; }
      const t1 = now();
      try {
        e.match.tick(DT);
        if (e.match.over && !e.match.reported) {
          e.match.reported = true;
          if (e.match.draft?.on) e.overAt = wall(); else e.endedAt = wall(); // with a draft the end screen starts when it is saved
          logAimFlags(e);
          recordEnd(e);
          if (draining) tell(e, DRAIN_TEXT.over);
          log.matchEnd?.({ seed: e.seed, winner: e.match.over.winner, seconds: e.match.over.time, humans: humans(e) });
        }
        if (e.match.draft?.on && e.match.draft.done && !e.settle) settle(e);
        e.spectators.tick();
      } catch (x) { log.error?.('tick', x); }
      const ms = now() - t1;
      e.tickMs = e.tickMs ? e.tickMs * 0.95 + ms * 0.05 : ms;
      stats.tickMsMax = Math.max(stats.tickMsMax, ms);
      e.owed = Math.max(0, e.owed - 1);
      e.lastPass = pass;
      stats.ticks++;
    }
    const spent = now() - t0;
    stats.passes++; stats.passMs += spent; stats.passMsMax = Math.max(stats.passMsMax, spent);
    sweep();
  }

  /**
   * Writes the match's result (once): the drafted match from its result, or an abandoned one (everybody left before the end).
   * Resolves when the stash is written and the players told; the entry's end screen timer starts then.
   */
  function settle(e, result = null) {
    if (e.settle) return e.settle;
    const m = e.match;
    const res = result ?? m.draft?.result();
    if (!outcomes || !res) return null;
    const seats = new Map(e.seats);
    const notify = (pids, msg) => {
      for (const c of e.conns) if (c.client?.player && pids.includes(c.client.player.id)) c.send(msg);
    };
    e.settle = outcomes.settle({ matchId: e.matchId, result: res, seats, notify })
      .catch((x) => { log.error?.('settle', x); })
      .then(() => { e.endedAt = wall(); });
    return e.settle;
  }

  /** A match is closing: save what can be saved. A finished one is drafted out and written; one nobody finished is an abandoned loss. */
  function settleOnClose(e) {
    recordEnd(e, 'unfinished');
    if (!outcomes || e.settle || !e.match.draft?.on) return;
    const d = e.match.draft;
    if (e.match.over) { d.finishNow(); settle(e); return; }
    if (![...e.seats.values()].some((s) => s.account)) return; // nobody to save for
    settle(e, d.abandon());
  }

  /** Garbage collection: empty matches (after the rejoin grace) and finished ones (after the end screen) close; the default restarts. */
  function sweep(t = wall()) {
    for (const e of [...entries.values()]) {
      if (e.match.over && e.overAt !== null && !e.settle && t - e.overAt >= (cfg.draftMaxSeconds ?? LOBBY.draftMaxSeconds) * 1000) { e.match.draft.finishNow(); settle(e); }
      if (e.isMain) {
        if (e.match.over && e.endedAt !== null && !draining && t - e.endedAt >= cfg.restartDelay * 1000) restartMain(e);
        else if (!e.conns.size && e.emptySince !== null && e.seats?.size && t - e.emptySince >= (cfg.emptyCloseSeconds ?? LOBBY.emptyCloseSeconds) * 1000) {
          settleOnClose(e);
          restartMain(e);
        }
        continue;
      }
      if (e.match.over && e.endedAt !== null && t - e.endedAt >= ((cfg.endedCloseSeconds ?? LOBBY.endedCloseSeconds) + (e.spectators.size ? e.spectators.delay : 0)) * 1000) close(e, 'ended');
      else if (!e.conns.size && e.emptySince !== null && t - e.emptySince >= (cfg.emptyCloseSeconds ?? LOBBY.emptyCloseSeconds) * 1000) close(e, 'empty');
    }
  }

  return {
    handle, route, prepareBring, ban, busy, drain, quickJoin, create, join, leave, drop, list, step, sweep, close, ensureMain, restartMain, stats,
    setOutcomes(o) { outcomes = o; },
    setCareer(c) { career = c; },
    setFriends(f) { friends = f; },
    setParties(p) { parties = p; },
    /**
     * Where the accounts in `ids` are connected: id -> { match: { id, name, team } } in a seat of a battle still going, or
     * { match: null } (watching, or not seated yet). For their friends only (server/friends.js).
     */
    whereabouts(ids) {
      const out = new Map();
      for (const e of entries.values()) {
        for (const c of [...e.conns, ...e.spectators.list()]) {
          const id = c.account?.id;
          if (id == null || !ids.has(id)) continue;
          const p = c.client?.player;
          if (p && !e.match.over) out.set(id, { match: { id: e.id, name: e.name, team: p.team } });
          else if (!out.has(id)) out.set(id, { match: null });
        }
      }
      return out;
    },
    /** Call before the sockets are closed on shutdown. */
    stopping() { stopping = true; },
    /** Give back the commitment of items prepareBring validated for a join that did not happen. */
    unbring(conn, items) { if (items?.length) outcomes?.release(items.map((i) => i.suid), conn.entry?.matchId); },
    /** Resolves when every result being written has been (before the database is closed). */
    async idle() { await Promise.allSettled([...entries.values()].map((x) => x.settle).filter(Boolean)); await outcomes?.idle(); await career?.idle(); },
    get draining() { return draining; },
    get(id) { return entries.get(id) ?? null; },
    get size() { return entries.size; },
    get main() { return main; },
    get max() { return maxMatches; },
    entries: () => [...entries.values()],
    humans,
    timing() {
      const per = [...entries.values()].filter((e) => e.conns.size).map((e) => ({ id: e.id, tickMs: e.tickMs }));
      return { ...stats, avgPassMs: stats.passes ? stats.passMs / stats.passes : 0, matches: per };
    },
    closeAll(why = 'closed') { for (const e of [...entries.values()]) close(e, why); },
  };
}
