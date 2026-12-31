// Match history and career stats (server/career.js): what gets written and when, through the real lobby, and the /api/profile answer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openStorage } from '../server/storage/index.js';
import { createCareer, readProfile, readStandings, rankBoard, findPlayer } from '../server/career.js';
import { createLobby } from '../server/lobby.js';
import { createApi } from '../server/api.js';
import { createAuth } from '../server/auth.js';
import { loadConfig } from '../server/config.js';
import { CAREER } from '../server/career-data.js';

async function world(ids = ['acc1', 'acc2', 'acc3']) {
  const db = await openStorage({ url: ':memory:' });
  for (const id of ids) await db.run('INSERT INTO accounts (id, username, username_lower, pass_hash, created_at) VALUES (?, ?, ?, ?, 0)', [id, id, id, 'x']);
  return db;
}

async function lobbyWorld() {
  const db = await world();
  const career = createCareer({ db });
  const lobby = createLobby({ cfg: loadConfig({}, { soldiers: 3 }) });
  lobby.setCareer(career);
  const enter = (account, team) => {
    const c = { send() {}, addr: account ?? 'guest', account: account ? { id: account, username: account } : null };
    assert.equal(lobby.route(c, { t: 'join', name: account ?? 'guest', race: 'terran', role: 'soldier', team, profession: 'aegis' }), true);
    return c;
  };
  const rows = () => db.query('SELECT * FROM match_history ORDER BY account, match_id');
  return { db, career, lobby, enter, rows };
}

test('a finished match writes one row per signed-in player, with the server\'s own figures; guests and bots none', async () => {
  const { db, career, lobby, enter, rows } = await lobbyWorld();
  const a = enter('acc1', 0);
  enter('acc2', 1);
  enter(null, 0);
  const m = lobby.main.match;
  Object.assign(a.client.player, { kills: 4, deaths: 2, assists: 1, damage: 312.6 });
  m.time += CAREER.minSeconds + 30;
  const score = m.draft.contribution().get(a.client.player.id);
  m.finish(0);
  lobby.step();
  lobby.step();
  await career.idle();
  const got = await rows();
  assert.deepEqual(got.map((r) => [r.account, r.outcome]), [['acc1', 'win'], ['acc2', 'loss']]);
  assert.deepEqual([got[0].kills, got[0].deaths, got[0].assists, got[0].damage, got[0].race, got[0].prof, got[0].role, got[0].people], [4, 2, 1, 313, 'terran', 'aegis', 'soldier', 3]);
  assert.ok(got[0].seconds >= CAREER.minSeconds + 30);
  const extra = JSON.parse(got[0].extra);
  assert.ok(score > 0);
  assert.deepEqual([extra.score, extra.captures, extra.alienKills, extra.healed], [score, 0, 0, 0]);
  const p = await readProfile(db, 'acc1');
  assert.deepEqual([p.totals.score, p.totals.captures, p.matches[0].score], [score, 0, score]);
  lobby.drop(a); // leaving the end screen changes nothing
  await career.idle();
  assert.equal((await rows())[0].outcome, 'win');
  await db.close();
});

test('leaving a running match is written as left; a moment in a match is not written; an empty match that is given up adds nothing more', async () => {
  const { db, career, lobby, enter, rows } = await lobbyWorld();
  const quick = enter('acc2', 1);
  lobby.drop(quick);
  const a = enter('acc1', 0);
  a.client.player.kills = 2;
  lobby.main.match.time += CAREER.minSeconds;
  lobby.drop(a);
  await career.idle();
  assert.deepEqual((await rows()).map((r) => [r.account, r.outcome, r.kills]), [['acc1', 'left', 2]]);
  lobby.sweep(Date.now() + 3600e3); // the empty main match starts over
  await career.idle();
  assert.equal((await rows()).length, 1);
  await db.close();
});

test('a match given up with people still in it is unfinished; a server shutdown writes nothing', async () => {
  for (const [why, want] of [['empty', 1], ['closed', 0]]) {
    const { db, career, lobby, rows } = await lobbyWorld();
    const c = { send() {}, addr: 'x', account: { id: 'acc3', username: 'acc3' } };
    const { entry } = lobby.create(c, { op: 'create', settings: {} });
    lobby.route(c, { t: 'join', name: 'acc3', race: 'terran', role: 'soldier' });
    entry.match.time += CAREER.minSeconds;
    lobby.close(entry, why);
    await career.idle();
    assert.deepEqual((await rows()).map((r) => r.outcome), want ? ['unfinished'] : []);
    await db.close();
  }
});

test('profile: totals, professions and pages of history, newest first, each account its own', async () => {
  const db = await world();
  let t = 1000;
  const career = createCareer({ db, now: () => t, minSeconds: 0 });
  const match = (time, winner) => ({ time, over: { time, winner }, players: new Map() });
  const n = CAREER.pageSize + 3;
  for (let i = 0; i < n; i++) {
    t = 1000 + Math.floor(i / 2); // two matches in the same millisecond: paging must not skip one
    career.record({ matchId: `m${String(i).padStart(3, '0')}`, name: 'Public match', settings: { size: 5 }, match: match(600, i % 3 ? 1 : 0) },
      { account: 'acc1', joined: 0 }, { team: 0, race: 'terran', prof: i % 4 ? 'aegis' : 'herald', role: 'soldier', kills: 2, deaths: 1, assists: 0, damage: 10 });
  }
  await career.idle();
  const p = await readProfile(db, 'acc1');
  assert.deepEqual([p.totals.matches, p.totals.wins, p.totals.losses, p.totals.kills, p.totals.seconds], [n, Math.ceil(n / 3), n - Math.ceil(n / 3), 2 * n, 600 * n]);
  assert.deepEqual(p.professions.map((x) => x.prof), ['aegis', 'herald']);
  assert.equal(p.matches.length, CAREER.pageSize);
  const q = await readProfile(db, 'acc1', { before: p.next });
  assert.equal(q.next, null);
  assert.equal(new Set([...p.matches, ...q.matches].map((m) => m.id)).size, n);
  assert.equal(p.matches[0].id, `m${String(n - 1).padStart(3, '0')}`);
  const none = await readProfile(db, 'acc2', { before: 'junk' });
  assert.equal(p.matches[0].score, undefined, 'a row without the figures');
  assert.deepEqual([none.totals.matches, none.totals.score, none.matches.length, none.next], [0, 0, 0, null]);
  await db.close();
});

test('GET /api/profile needs a session and answers for that account only', async () => {
  const db = await world([]);
  const auth = createAuth(db);
  const api = createApi({ db, auth, config: loadConfig({}) });
  const { token } = await auth.register({ username: 'Nova', password: 'correct horse battery' }, '1');
  const call = async (headers) => {
    const res = { headers: {}, writeHead(s) { this.status = s; }, end(b) { this.body = JSON.parse(b); } };
    await api({ method: 'GET', url: '/api/profile', headers, socket: {} }, res);
    return res;
  };
  assert.equal((await call({})).status, 401);
  const ok = await call({ authorization: `Bearer ${token}` });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.account.username, 'Nova');
  assert.equal(typeof ok.body.account.createdAt, 'number');
  assert.deepEqual(ok.body.matches, []);
  await db.close();
});

test('leaderboards: sums per account, shared places, the win-rate minimum, and the with-people filter', async () => {
  const db = await world();
  const career = createCareer({ db, minSeconds: 0 });
  let id = 0;
  const play = (account, won, { people = 1, kills = 0 } = {}) => {
    const players = new Map(Array.from({ length: people }, (_, i) => [i, { bot: false }]));
    career.record({ matchId: `m${id++}`, name: 'x', settings: { size: 5 }, match: { time: 600, over: { time: 600, winner: won ? 0 : 1 }, players } },
      { account, joined: 0 }, { team: 0, race: 'terran', prof: 'aegis', role: 'soldier', kills, deaths: 0, assists: 0, damage: 0 });
  };
  for (let i = 0; i < CAREER.boardMinDecided; i++) play('acc1', i < 4);
  play('acc2', true, { people: 2, kills: 5 });
  for (let i = 0; i < 4; i++) play('acc3', true);
  await career.idle();
  const all = await readStandings(db);
  const wins = rankBoard(all, 'wins', 'acc2');
  assert.deepEqual(wins.rows.map((r) => [r.username, r.value, r.rank]), [['acc1', 4, 1], ['acc3', 4, 1], ['acc2', 1, 3]]);
  assert.deepEqual([wins.you.rank, wins.you.matches], [3, 1]);
  assert.deepEqual(rankBoard(all, 'winRate', 'acc2').rows.map((r) => [r.username, r.value]), [['acc1', 40]], 'too few matches is not ranked');
  assert.equal(rankBoard(all, 'winRate', 'acc2').you, null);
  assert.deepEqual(rankBoard(all, 'kills').rows.map((r) => r.username), ['acc2'], 'zero is not ranked');
  assert.deepEqual(rankBoard(await readStandings(db, { others: true }), 'wins').rows.map((r) => r.username), ['acc2']);
  const ban = (id, until, lifted = null) => db.run('INSERT INTO account_bans (id, account, reason, created_at, until, banned_by, lifted_at) VALUES (?, ?, ?, 0, ?, ?, ?)', [`b-${id}`, id, '', until, 'admin', lifted]);
  await ban('acc1', null);
  await ban('acc2', 500, null);
  await ban('acc3', null, 1);
  const names = async (opts) => rankBoard(await readStandings(db, opts), 'wins').rows.map((r) => r.username);
  assert.deepEqual(await names({ now: 100 }), ['acc3'], 'banned accounts are off the boards; a lifted ban is not');
  assert.deepEqual(await names({ now: 1000 }), ['acc3', 'acc2'], 'an ended ban is over');
  assert.equal((await findPlayer(db, 'ACC2')).username, 'acc2');
  assert.equal(await findPlayer(db, 'nobody'), null);
  await db.close();
});

test('GET /api/player and /api/leaderboard need a session and give out no account ids', async () => {
  const db = await world([]);
  const auth = createAuth(db);
  const api = createApi({ db, auth, config: loadConfig({}) });
  const { token } = await auth.register({ username: 'Nova', password: 'correct horse battery' }, '1');
  await auth.register({ username: 'Vega', password: 'correct horse battery' }, '2');
  const call = async (url, headers = { authorization: `Bearer ${token}` }) => {
    const res = { headers: {}, writeHead(s) { this.status = s; }, end(b) { this.body = JSON.parse(b); } };
    await api({ method: 'GET', url, headers, socket: {} }, res);
    return res;
  };
  assert.equal((await call('/api/player?name=vega', {})).status, 401);
  assert.equal((await call('/api/leaderboard', {})).status, 401);
  const other = await call('/api/player?name=vega');
  assert.equal(other.status, 200);
  assert.deepEqual(Object.keys(other.body.account).sort(), ['createdAt', 'username']);
  assert.equal((await call('/api/player?name=nobody')).status, 404);
  assert.equal((await call('/api/player')).status, 404);
  const board = await call('/api/leaderboard?by=kills&people=others');
  assert.deepEqual([board.status, board.body.rows, board.body.you], [200, [], null]);
  assert.equal((await call('/api/leaderboard?by=constructor')).status, 422);
  await db.close();
});
