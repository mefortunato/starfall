// Player reports and kicks for lobby matches. The lobby owns the sockets and does the removing; this module knows who is in a
// match (by a per-match `sid` that survives restarts and leaving), what they said lately, who may remove whom, and who may not
// come back. Muting never reaches the server. Numbers and texts: shared/moderation-data.js. Protocol: docs/ARCHITECTURE.md `social`.
//
// Who may remove: the person who created the match, at once; anybody else by vote, more than half of the other seated people
// and at least two (one vote per account or address). Reports are JSON lines in FEEDBACK_DIR: names, the reason, the note and
// the reported person's recent chat in that match. Addresses are never written.

import { randomBytes } from 'node:crypto';
import { MODERATION as M, MODERATION_TEXT as T, REPORT_REASONS } from '../shared/moderation-data.js';
import { RateTable, TokenBucket, normKey } from './limiter.js';

const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

const addrKey = (addr) => `a:${normKey(addr)}`; // (IPv6: a /64 is one household)

/** One vote and one ban key per person: the account when signed in, else the address. */
const voterKey = (c) => (c.account?.id != null ? `u:${c.account.id}` : c.addr ? addrKey(c.addr) : c);
const banKeys = (c) => [c.account?.id != null ? `u:${c.account.id}` : null, c.addr ? addrKey(c.addr) : null].filter(Boolean);

/** @param {{ store?: { append(record) }, now?: () => number, log?: object }} o */
export function createModeration({ store = null, now = Date.now, log = null } = {}) {
  const reportRate = new RateTable(M.reportsPerAddress, M.reportsPerAddress / M.reportWindow);

  /** The state of one lobby entry. `entry` is read for name, seed, owner and hostConn. */
  function room(entry) {
    const people = new Map(); // sid -> { sid, conn (null once gone), name, team, spec, account, addr, chat, reporters }
    const banned = new Map(); // ban key -> until (ms)
    const votes = new Map();  // sid -> { voters: Set, until }
    let nextSid = 1;

    const isHost = (conn) => {
      const o = entry.owner;
      if (!o) return false; // the public match has no host
      if (o.account !== null) return conn.account?.id === o.account;
      if (conn === entry.hostConn) return true;
      return entry.hostConn?.entry !== entry && !!conn.addr && conn.addr === o.addr; // the host came back on a new socket
    };

    function refresh(q) {
      const c = q.conn;
      if (!c) return q;
      const p = c.client?.player;
      if (p) { q.name = p.name; q.team = p.team; q.spec = false; }
      q.account = c.account ?? null;
      q.addr = c.addr ?? '';
      return q;
    }

    /** Registers a connection that holds a seat or watches. */
    function enter(conn) {
      let q = conn.social?.room === api ? people.get(conn.social.sid) : null;
      if (!q) {
        const sid = nextSid++;
        q = { sid, conn, name: conn.watch ? String(conn.watch.name || 'Spectator') : '', team: null, spec: !!conn.watch, account: null, addr: '', chat: [], reporters: new Set() };
        people.set(sid, q);
        conn.social = { room: api, sid, bucket: conn.social?.bucket };
      }
      return refresh(q);
    }

    function leave(conn) {
      if (conn.social?.room !== api) return;
      const q = people.get(conn.social.sid);
      if (q) { refresh(q); q.conn = null; }
      for (const v of votes.values()) v.voters.delete(voterKey(conn));
      const gone = [...people.values()].filter((x) => !x.conn);
      for (const x of gone.slice(0, Math.max(0, gone.length - M.goneKept))) { people.delete(x.sid); votes.delete(x.sid); }
      conn.social = { bucket: conn.social.bucket };
    }

    function said(conn, text) {
      if (typeof text !== 'string') return;
      const q = enter(conn);
      q.chat.push({ at: new Date(now()).toISOString(), m: text.replace(CONTROL, '').slice(0, 200) });
      if (q.chat.length > M.chatKept) q.chat.shift();
    }

    function isBanned(conn) {
      if (isHost(conn)) return false;
      const t = now();
      return banKeys(conn).some((k) => {
        if ((banned.get(k) ?? 0) > t) return true;
        banned.delete(k);
        return false;
      });
    }

    const present = () => [...people.values()].filter((q) => q.conn).map(refresh);
    /** The seated people who have a say about `target`, one per person. */
    const electors = (target) => {
      const out = new Set();
      for (const q of present()) if (!q.spec && q !== target && q.conn.client?.player) out.add(voterKey(q.conn));
      if (target.account?.id != null) out.delete(`u:${target.account.id}`);
      if (target.addr) out.delete(addrKey(target.addr));
      return out;
    };
    const needed = (n) => Math.max(M.minVotes, Math.floor(n / 2) + 1);
    const tally = (sid, voters) => {
      const v = votes.get(sid);
      if (v && v.until <= now()) votes.delete(sid);
      return [...(votes.get(sid)?.voters ?? [])].filter((k) => voters.has(k));
    };

    /** What the panel shows one connection. */
    function view(conn) {
      const me = enter(conn);
      return {
        t: 'social', k: 'people', you: me.sid, host: isHost(conn), match: { id: entry.id, name: entry.name },
        people: present().map((q) => {
          const voters = electors(q), mine = tally(q.sid, voters);
          const befriend = !!conn.account && !!q.account && q.account.id !== conn.account.id; // signed in on both ends
          return { sid: q.sid, name: q.name, team: q.team, spec: q.spec, host: isHost(q.conn), votes: mine.length, need: needed(voters.size), voted: mine.includes(voterKey(conn)), ...(befriend ? { befriend } : {}) };
        }),
      };
    }

    function report(conn, msg) {
      const me = enter(conn), q = people.get(msg.sid);
      if (!q) return { ok: false, m: T.gone };
      if (q === me) return { ok: false, m: T.self };
      if (!REPORT_REASONS.some(([id]) => id === msg.reason)) return { ok: false, m: T.reportFailed };
      if (q.reporters.has(voterKey(conn))) return { ok: false, m: T.reportedAlready };
      if (!store) return { ok: false, m: T.reportFailed };
      if (!reportRate.take(conn.addr || '?', now())) return { ok: false, m: T.reportRate };
      refresh(q);
      const who = (x) => ({ name: x.name, ...(x.account ? { account: x.account.username } : {}), ...(x.spec ? { spectator: true } : {}) });
      const note = typeof msg.note === 'string' ? msg.note.replace(CONTROL, '').trim().slice(0, M.maxNote) : '';
      try {
        store.append({ id: randomBytes(5).toString('hex'), ts: new Date(now()).toISOString(), reason: msg.reason, ...(note ? { note } : {}),
          match: { id: entry.id, name: entry.name, seed: entry.seed }, reporter: who(me), reported: who(q), chat: q.chat.slice() });
      } catch (e) { log?.error?.('report', e); return { ok: false, m: T.reportFailed }; }
      q.reporters.add(voterKey(conn));
      log?.event?.('report', { reason: msg.reason });
      return { ok: true, m: T.reported };
    }

    /** Keeps whoever is on this connection out of the match for banSeconds. */
    function ban(conn) {
      const until = now() + M.banSeconds * 1000;
      for (const k of banKeys(conn)) banned.set(k, until);
    }

    /** A kick request. { ok: false, m } refused; { ok: true, remove: q } pass; { ok: true, notice } a vote was counted. */
    function kick(conn, msg) {
      const me = enter(conn), q = people.get(msg.sid);
      if (!q) return { ok: false, m: T.gone };
      refresh(q);
      if (q === me) return { ok: false, m: T.self };
      if (!isHost(conn)) {
        if (q.conn && isHost(q.conn)) return { ok: false, m: T.host };
        if (me.spec || !conn.client?.player) return { ok: false, m: T.spectatorVote };
        const voters = electors(q), key = voterKey(conn);
        if (voters.size < M.minVotes) return { ok: false, m: T.fewVoters };
        if (!voters.has(key)) return { ok: false, m: T.self };
        const had = tally(q.sid, voters);
        if (had.includes(key)) return { ok: true };
        const v = votes.get(q.sid) ?? { voters: new Set(), until: now() + M.voteSeconds * 1000 };
        v.voters.add(key);
        votes.set(q.sid, v);
        const n = had.length + 1, need = needed(voters.size);
        if (n < need) return { ok: true, notice: T.voted(me.name, q.name, n, need) };
      }
      votes.delete(q.sid);
      ban(q.conn ?? { account: q.account, addr: q.addr });
      return { ok: true, remove: q };
    }

    /** One `social` message per call passes this first. */
    function allow(conn) {
      conn.social ??= {};
      conn.social.bucket ??= new TokenBucket(M.burst, M.perSec);
      return conn.social.bucket.take();
    }

    /** The account id behind a person on the panel, or null (a guest, or gone). */
    const accountOf = (sid) => people.get(sid)?.account?.id ?? null;

    const api = { accountOf, enter, leave, said, banned: isBanned, ban, isHost, view, report, kick, allow };
    return api;
  }

  return { room };
}
