// Match history and career stats. Online matches on a server with a database, signed-in people only: guests, bots and solo play
// never persist. Everything comes from the server's own match, never from a client.
//
// A row is written when a person leaves a running match ('left'), when the match ends ('win' | 'loss'), or when it is given up
// before the end ('unfinished'). One row per account and match: a later write replaces it. A server shutdown writes nothing
// for the people still in a match. A failed write is logged and costs the row, never the match.

import { CAREER } from './career-data.js';

const whole = (n) => Math.max(0, Math.round(Number(n) || 0));

const COLUMNS = ['account', 'match_id', 'ended_at', 'match_name', 'team_size', 'people', 'team', 'race', 'prof', 'role', 'outcome', 'seconds', 'kills', 'deaths', 'assists', 'damage', 'extra'];
// The figures kept in `extra`: the match's contribution score and what fed it (systems/draft.js).
const DEEDS = ['captures', 'defences', 'alienKills', 'healed', 'repaired'];
const EXTRA = ['score', ...DEEDS];
const extraSum = (k) => `SUM(json_extract(extra, '$.${k}')) AS ${k}`;

function extraOf(match, p) {
  const d = match.draft?.deeds(p.id);
  if (!d) return {};
  return { score: whole(match.draft.contribution().get(p.id)), ...Object.fromEntries(DEEDS.map((k) => [k, whole(d[k])])) };
}

const UPSERT = `INSERT INTO match_history (${COLUMNS.join(', ')}) VALUES (${COLUMNS.map(() => '?').join(', ')})
  ON CONFLICT (account, match_id) DO UPDATE SET ${COLUMNS.slice(2).map((c) => `${c} = excluded.${c}`).join(', ')}`;

export function createCareer({ db, log = {}, now = Date.now, minSeconds = CAREER.minSeconds } = {}) {
  const flights = new Set();

  /**
   * Record one seat: entry is the lobby's match entry, seat its { account, joined } and p the match's player, read now.
   * `outcome` is 'left' or 'unfinished'; leave it out for a match that ended.
   */
  function record(entry, seat, p, outcome) {
    if (!seat?.account || !p || p.bot) return null;
    const match = entry.match;
    const seconds = whole((match.over?.time ?? match.time) - (seat.joined ?? 0));
    if (seconds < minSeconds) return null;
    let people = 0;
    for (const q of match.players.values()) if (!q.bot) people++;
    const result = outcome ?? (match.over.winner === p.team ? 'win' : 'loss');
    const row = [
      seat.account, entry.matchId, now(), entry.name, entry.settings.size, people, p.team, p.race, p.prof ?? null, p.role, result,
      seconds, whole(p.kills), whole(p.deaths), whole(p.assists), whole(p.damage), JSON.stringify(extraOf(match, p)),
    ];
    const write = db.run(UPSERT, row).catch((e) => { log.error?.('career', e); });
    flights.add(write);
    write.finally(() => flights.delete(write));
    return write;
  }

  return { record, idle: () => Promise.allSettled([...flights]) };
}

/**
 * What an account has done: totals over every match, matches and wins by profession, and one page of history, newest first.
 * `before` is the `next` of the page above ('<ended_at>-<match id>').
 */
export async function readProfile(db, account, { before, limit = CAREER.pageSize } = {}) {
  const t = await db.get(
    `SELECT COUNT(*) AS matches, SUM(outcome = 'win') AS wins, SUM(outcome = 'loss') AS losses, SUM(outcome = 'left') AS "left",
            SUM(outcome = 'unfinished') AS unfinished, SUM(role = 'commander') AS commanded, SUM(seconds) AS seconds,
            SUM(kills) AS kills, SUM(deaths) AS deaths, SUM(assists) AS assists, SUM(damage) AS damage,
            ${EXTRA.map(extraSum).join(', ')}
       FROM match_history WHERE account = ?`,
    [account],
  );
  const totals = Object.fromEntries(Object.entries(t).map(([k, v]) => [k, v ?? 0]));
  const professions = await db.query(
    `SELECT prof, COUNT(*) AS matches, SUM(outcome = 'win') AS wins FROM match_history
      WHERE account = ? AND role = 'soldier' AND prof IS NOT NULL GROUP BY prof ORDER BY matches DESC, prof`,
    [account],
  );
  const cursor = /^(\d{1,15})-([A-Za-z0-9_]{1,64})$/.exec(before ?? '');
  const rows = await db.query(
    `SELECT match_id, ended_at, match_name, team_size, people, team, race, prof, role, outcome, seconds, kills, deaths, assists, damage, extra
       FROM match_history WHERE account = ? ${cursor ? 'AND (ended_at < ? OR (ended_at = ? AND match_id < ?))' : ''}
      ORDER BY ended_at DESC, match_id DESC LIMIT ?`,
    [account, ...(cursor ? [Number(cursor[1]), Number(cursor[1]), cursor[2]] : []), limit + 1],
  );
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  return {
    totals, professions,
    matches: page.map((r) => ({
      id: r.match_id, endedAt: r.ended_at, name: r.match_name, size: r.team_size, people: r.people, team: r.team, race: r.race, prof: r.prof,
      role: r.role, outcome: r.outcome, seconds: r.seconds, kills: r.kills, deaths: r.deaths, assists: r.assists, damage: r.damage, ...JSON.parse(r.extra),
    })),
    next: rows.length > limit ? `${last.ended_at}-${last.match_id}` : null,
  };
}
