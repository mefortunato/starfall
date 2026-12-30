// The friends list (DESIGN §11.6): requests, acceptance, removal, and whether each friend is around. A friendship needs both
// sides, and only friends learn where somebody is. Who is in which match comes from the lobby (`where`); "online" is a memory of
// who asked for their list lately. Rows: storage/migrations/008-friends.sql.

import { FRIENDS, USERNAME } from './account-data.js';
import { RateLimiter } from './ratelimit.js';

const TEXT = {
  unknown: 'No account has that name',
  self: 'That is you',
  full: 'Your friends list is full',
  theirs: 'They have too many requests waiting',
  rate: 'Too many changes, try again shortly',
  sent: (n) => `Friend request sent to ${n}`,
  already: (n) => `You are already friends with ${n}`,
  asked: (n) => `You have already asked ${n}`,
  accepted: (n) => `You and ${n} are now friends`,
  removed: (n) => `Removed ${n}`,
};

/** @param {{ db, where?: (ids: Set<string>) => Map<string, { match: object|null }>, now?: () => number }} o */
export function createFriends({ db, where = () => new Map(), now = Date.now }) {
  const seen = new Map(); // account id -> when it last asked for its list
  const changes = new RateLimiter(FRIENDS.limit, { now });

  function touch(id) {
    seen.delete(id); // (re-inserted: the oldest entry stays first)
    seen.set(id, now());
    if (seen.size > FRIENDS.maxTracked) seen.delete(seen.keys().next().value);
  }

  const byName = (name) => (typeof name === 'string' && name.length <= USERNAME.max
    ? db.get('SELECT id, username FROM accounts WHERE username_lower = ?', [name.trim().toLowerCase()]) : undefined);
  const byId = (id) => db.get('SELECT id, username FROM accounts WHERE id = ?', [id]);

  function spend(me) {
    const key = `fr:${me}`, wait = changes.wait(key);
    if (!wait) changes.hit(key);
    return !wait;
  }

  /** Asks `other` ({ id, username }) to be friends; accepts instead when they had already asked. */
  async function request(me, other) {
    const no = (code) => ({ ok: false, code, m: TEXT[code] });
    if (!spend(me)) return no('rate');
    if (!other) return no('unknown');
    if (other.id === me) return no('self');
    const n = other.username;
    return db.transaction(async (tx) => {
      const mine = await tx.get('SELECT 1 AS x FROM friends WHERE account = ? AND friend = ?', [me, other.id]);
      const theirs = await tx.get('SELECT 1 AS x FROM friends WHERE account = ? AND friend = ?', [other.id, me]);
      if (mine) return { ok: true, m: theirs ? TEXT.already(n) : TEXT.asked(n) };
      if ((await tx.get('SELECT COUNT(*) AS n FROM friends WHERE account = ?', [me])).n >= FRIENDS.max) return no('full');
      if (!theirs) {
        const waiting = await tx.get('SELECT COUNT(*) AS n FROM friends f WHERE f.friend = ? AND NOT EXISTS (SELECT 1 FROM friends b WHERE b.account = f.friend AND b.friend = f.account)', [other.id]);
        if (waiting.n >= FRIENDS.maxIncoming) return no('theirs');
      }
      await tx.run('INSERT INTO friends (account, friend, created_at) VALUES (?, ?, ?)', [me, other.id, now()]);
      return { ok: true, m: theirs ? TEXT.accepted(n) : TEXT.sent(n) };
    });
  }

  return {
    add: async (me, username) => request(me, await byName(username)),
    /** The same, for somebody met in a match: the caller knows their account, not their name. */
    addId: async (me, id) => request(me, await byId(id)),

    /** Unfriend, decline their request, or take back mine: both rows go. */
    async remove(me, username) {
      if (!spend(me)) return { ok: false, code: 'rate', m: TEXT.rate };
      const other = await byName(username);
      if (!other) return { ok: false, code: 'unknown', m: TEXT.unknown };
      await db.run('DELETE FROM friends WHERE (account = ? AND friend = ?) OR (account = ? AND friend = ?)', [me, other.id, other.id, me]);
      return { ok: true, m: TEXT.removed(other.username) };
    },

    /** { friends: [{ username, status: 'match' | 'online' | 'offline', match? }], incoming: [username], outgoing: [username] } */
    async list(me) {
      touch(me);
      const rows = await db.query(
        `SELECT a.id, a.username, MAX(f.account = ?) AS mine, MAX(f.friend = ?) AS theirs
           FROM friends f JOIN accounts a ON a.id = CASE WHEN f.account = ? THEN f.friend ELSE f.account END
          WHERE f.account = ? OR f.friend = ? GROUP BY a.id ORDER BY a.username_lower`,
        [me, me, me, me, me],
      );
      const both = rows.filter((r) => r.mine && r.theirs);
      const here = where(new Set(both.map((r) => r.id)));
      const t = now();
      return {
        friends: both.map((r) => {
          const at = here.get(r.id);
          if (at?.match) return { username: r.username, status: 'match', match: at.match };
          return { username: r.username, status: at || t - (seen.get(r.id) ?? -Infinity) < FRIENDS.onlineMs ? 'online' : 'offline' };
        }),
        incoming: rows.filter((r) => !r.mine).map((r) => r.username),
        outgoing: rows.filter((r) => !r.theirs).map((r) => r.username),
      };
    },
  };
}
