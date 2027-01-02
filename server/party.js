// Parties (DESIGN §11.7): a few friends who join online battles on one side and have a chat of their own. The leader invites
// friends; a party lives in memory only (a server restart ends it). Who is in which battle comes from the lobby (`where`), and
// the lobby asks `of()` when it seats somebody, so party members land together. Numbers: account-data.js PARTY.
// HTTP: GET / POST /api/party (server/api.js).

import { PARTY } from './account-data.js';
import { RateLimiter } from './ratelimit.js';

const TEXT = {
  notFriend: 'You can only invite your friends',
  notLeader: 'Only the party leader can do that',
  full: `A party holds ${PARTY.max} people`,
  theirs: 'They have too many invites waiting',
  rate: 'Slow down a little',
  gone: 'That invite has run out',
  none: 'You are not in a party',
  member: (n) => `${n} is already in your party`,
  absent: (n) => `${n} is not in your party`,
  invited: (n) => `Invited ${n}`,
  joined: (n) => `You are in ${n}'s party`,
  declined: 'Invite declined',
  left: 'You left the party',
  removed: (n) => `Removed ${n}`,
  empty: 'Say something first',
};
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202f\u2060-\u206f\ufeff]/g;

/** @param {{ db, where?: (ids: Set<string>) => Map<string, { match: object|null }>, now?: () => number }} o */
export function createParties({ db, where = () => new Map(), now = Date.now }) {
  const parties = new Map(); // party id -> { id, leader, members: Map(account id -> name), invites: Map(account id -> { name, at }), chat: [] }
  const inParty = new Map(); // account id -> party id
  const seen = new Map();    // account id -> when it last asked
  const invites = new RateLimiter(PARTY.inviteLimit, { now });
  const talk = new RateLimiter(PARTY.chatLimit, { now });
  let nextId = 1, nextLine = 1, swept = 0;

  const no = (code, m = TEXT[code]) => ({ ok: false, code, m });
  const yes = (m) => ({ ok: true, m });
  const partyFor = (id) => parties.get(inParty.get(id)) ?? null;
  const online = (id) => now() - (seen.get(id) ?? -Infinity) < PARTY.onlineMs;

  function end(party) {
    for (const id of party.members.keys()) inParty.delete(id);
    parties.delete(party.id);
  }

  /** A party of one with nobody left to wait for is no party. */
  function settle(party) {
    if (!party.members.size) { end(party); return; }
    if (!party.members.has(party.leader)) { party.leader = party.members.keys().next().value; party.invites.clear(); }
    if (party.members.size === 1 && !party.invites.size) end(party);
  }

  function take(id) {
    const party = partyFor(id);
    if (!party) return;
    party.members.delete(id);
    inParty.delete(id);
    settle(party);
  }

  /** Invites run out, and members who have not been heard from (and are in no battle) are let go. */
  function sweep(force = false) {
    const t = now();
    if (!force && t - swept < PARTY.sweepMs) return;
    swept = t;
    for (const party of [...parties.values()]) {
      for (const [id, inv] of party.invites) if (t - inv.at >= PARTY.inviteMs) party.invites.delete(id);
      const quiet = [...party.members.keys()].filter((id) => t - (seen.get(id) ?? -Infinity) >= PARTY.dropMs);
      if (quiet.length) {
        const here = where(new Set(quiet));
        for (const id of quiet) if (!here.get(id)?.match) { party.members.delete(id); inParty.delete(id); }
      }
      settle(party);
    }
    for (const [id, at] of seen) if (t - at >= PARTY.dropMs && !inParty.has(id)) seen.delete(id);
  }

  const friendByName = (me, name) => (typeof name === 'string' ? db.get(
    `SELECT a.id, a.username FROM accounts a
       JOIN friends f ON f.account = ? AND f.friend = a.id
       JOIN friends b ON b.account = a.id AND b.friend = ?
      WHERE a.username_lower = ?`,
    [me, me, name.trim().toLowerCase()],
  ) : undefined);

  const named = (map, name, nameOf = (v) => v) => {
    const k = typeof name === 'string' ? name.trim().toLowerCase() : '';
    for (const [id, v] of map) if (nameOf(v).toLowerCase() === k) return id;
    return null;
  };

  function spend(limiter, key) {
    const wait = limiter.wait(key);
    if (!wait) limiter.hit(key);
    return !wait;
  }

  const actions = {
    /** me: { id, username }. */
    async invite(me, { username }) {
      if (!spend(invites, `pi:${me.id}`)) return no('rate');
      const other = await friendByName(me.id, username);
      if (!other) return no('notFriend');
      let party = partyFor(me.id); // (read after the await: two invites at once make one party)
      if (party && party.leader !== me.id) return no('notLeader');
      if (party?.members.has(other.id)) return no('member', TEXT.member(other.username));
      if (party && !party.invites.has(other.id) && party.members.size + party.invites.size >= PARTY.max) return no('full');
      let waiting = 0;
      for (const p of parties.values()) if (p !== party && p.invites.has(other.id)) waiting++;
      if (waiting >= PARTY.maxWaiting) return no('theirs');
      if (!party) {
        party = { id: nextId++, leader: me.id, members: new Map([[me.id, me.username]]), invites: new Map(), chat: [] };
        parties.set(party.id, party);
        inParty.set(me.id, party.id);
      }
      party.invites.set(other.id, { name: other.username, at: now() });
      return yes(TEXT.invited(other.username));
    },
    /** `username`: the leader who asked. Leaves whatever party you were in. */
    accept(me, { username }) {
      const party = [...parties.values()].find((p) => p.invites.has(me.id) && p.members.get(p.leader)?.toLowerCase() === String(username).toLowerCase());
      if (!party) return no('gone');
      if (party.members.size >= PARTY.max) return no('full');
      party.invites.delete(me.id);
      take(me.id);
      party.members.set(me.id, me.username);
      inParty.set(me.id, party.id);
      return yes(TEXT.joined(party.members.get(party.leader)));
    },
    decline(me, { username }) {
      for (const party of [...parties.values()]) {
        if (!party.invites.has(me.id) || party.members.get(party.leader)?.toLowerCase() !== String(username).toLowerCase()) continue;
        party.invites.delete(me.id);
        settle(party);
      }
      return yes(TEXT.declined);
    },
    leave(me) {
      if (!partyFor(me.id)) return no('none');
      take(me.id);
      return yes(TEXT.left);
    },
    /** The leader removes a member, or takes an invite back. */
    kick(me, { username }) {
      const party = partyFor(me.id);
      if (!party) return no('none');
      if (party.leader !== me.id) return no('notLeader');
      const member = named(party.members, username);
      const asked = named(party.invites, username, (v) => v.name);
      if (member === me.id || (member === null && asked === null)) return no('absent', TEXT.absent(String(username).slice(0, 20)));
      const name = member !== null ? party.members.get(member) : party.invites.get(asked).name;
      if (member !== null) { party.members.delete(member); inParty.delete(member); }
      if (asked !== null) party.invites.delete(asked);
      settle(party);
      return yes(TEXT.removed(name));
    },
    say(me, { m }) {
      const party = partyFor(me.id);
      if (!party) return no('none');
      const text = typeof m === 'string' ? m.replace(CONTROL, ' ').trim().slice(0, PARTY.maxChat) : '';
      if (!text) return no('empty');
      if (!spend(talk, `ps:${me.id}`)) return no('rate');
      party.chat.push({ n: nextLine++, from: me.username, m: text });
      if (party.chat.length > PARTY.chatKept) party.chat.shift();
      return yes('');
    },
  };

  /** What one person is shown. Asking also marks them as around. */
  function view(me) {
    seen.set(me.id, now());
    sweep();
    const mine = partyFor(me.id);
    const waiting = [...parties.values()].filter((p) => p.invites.has(me.id) && now() - p.invites.get(me.id).at < PARTY.inviteMs).map((p) => p.members.get(p.leader));
    if (!mine) return { party: null, invites: waiting, battle: null };
    const here = where(new Set(mine.members.keys()));
    const members = [...mine.members].map(([id, username]) => {
      const at = here.get(id);
      return { username, leader: id === mine.leader, ...(at?.match ? { status: 'match', match: at.match } : { status: at || online(id) ? 'online' : 'away' }) };
    });
    // The battle to offer: the leader's, else the first member's; none while I am already in it.
    const own = here.get(me.id)?.match?.id;
    const ordered = [mine.leader, ...mine.members.keys()].filter((id) => id !== me.id);
    const first = ordered.find((id) => here.get(id)?.match);
    const at = first === undefined ? null : here.get(first).match;
    const battle = at && at.id !== own ? { ...at, who: mine.members.get(first) } : null;
    return {
      party: { leader: mine.members.get(mine.leader), you: me.username, members, invited: [...mine.invites.values()].map((v) => v.name), chat: mine.chat.slice() },
      invites: waiting,
      battle,
    };
  }

  return {
    view,
    /** One of `invite`, `accept`, `decline`, `leave`, `kick`, `say`: { ok, m, code? }, or null for an unknown op. */
    async act(me, op, body = {}) {
      if (!Object.hasOwn(actions, op)) return null;
      seen.set(me.id, now());
      sweep(true);
      return actions[op](me, body);
    },
    /** For the lobby: the party of an account as { id, members: [account id] }, or null. `members` are those who are around. */
    of(id) {
      const party = partyFor(id);
      if (!party) return null;
      return { id: party.id, members: [...party.members.keys()].filter((m) => m === id || online(m)) };
    },
    /** A banned account: out of its party, its invites gone. */
    drop(id) {
      for (const p of [...parties.values()]) if (p.invites.delete(id)) settle(p);
      take(id);
      seen.delete(id);
    },
  };
}
