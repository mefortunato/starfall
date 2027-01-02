// Parties: the rules (server/party.js), seating party members together (server/lobby.js), the HTTP API through the real server
// module, and the page's pure half.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { createApp } from '../server/app.js';
import { createParties } from '../server/party.js';
import { createLobby } from '../server/lobby.js';
import { loadConfig } from '../server/config.js';
import { createLogger } from '../server/log.js';
import { openStorage } from '../server/storage/index.js';
import { PARTY } from '../server/account-data.js';
import { partyCard, canInvite, createParty, EMPTY } from '../client/src/party.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-party-'));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const who = (n) => ({ id: `id_${n}`, username: n });
/** A database where Ann is friends with every other name. */
async function world(names) {
  const db = await openStorage({ url: ':memory:' });
  for (const n of names) await db.run('INSERT INTO accounts (id, username, username_lower, pass_hash, created_at, last_login_at) VALUES (?, ?, ?, ?, 0, 0)', [`id_${n}`, n, n.toLowerCase(), 'x']);
  for (const n of names.slice(1)) {
    for (const [a, b] of [[names[0], n], [n, names[0]]]) await db.run('INSERT INTO friends (account, friend, created_at) VALUES (?, ?, 0)', [`id_${a}`, `id_${b}`]);
  }
  return db;
}
const join = async (p, leader, ...others) => {
  for (const n of others) {
    assert.equal((await p.act(who(leader), 'invite', { username: n })).ok, true);
    assert.equal((await p.act(who(n), 'accept', { username: leader })).ok, true);
  }
};
const names = (p, n) => p.view(who(n)).party?.members.map((m) => m.username) ?? null;

test('only friends are invited, only the leader invites, and accepting makes the party', async () => {
  const db = await world(['Ann', 'Bo', 'Cy']);
  await db.run('INSERT INTO accounts (id, username, username_lower, pass_hash, created_at, last_login_at) VALUES (?, ?, ?, ?, 0, 0)', ['id_Eve', 'Eve', 'eve', 'x']);
  const p = createParties({ db });
  assert.equal((await p.act(who('Ann'), 'invite', { username: 'Eve' })).code, 'notFriend');
  assert.equal((await p.act(who('Bo'), 'invite', { username: 'Cy' })).code, 'notFriend', 'Bo and Cy are not friends');
  assert.equal((await p.act(who('Ann'), 'invite', { username: { $: 1 } })).code, 'notFriend');
  assert.equal((await p.act(who('Ann'), 'invite', { username: 'bo' })).ok, true);
  assert.deepEqual(p.view(who('Bo')).invites, ['Ann']);
  assert.equal(p.view(who('Bo')).party, null);
  assert.equal((await p.act(who('Bo'), 'accept', { username: 'ann' })).ok, true);
  assert.deepEqual(names(p, 'Bo'), ['Ann', 'Bo']);
  await db.run('INSERT INTO friends (account, friend, created_at) VALUES (?, ?, 0), (?, ?, 0)', ['id_Bo', 'id_Cy', 'id_Cy', 'id_Bo']);
  assert.equal((await p.act(who('Bo'), 'invite', { username: 'Cy' })).code, 'notLeader');
  assert.equal((await p.act(who('Bo'), 'kick', { username: 'Ann' })).code, 'notLeader');
  await db.close();
});

test('chat, removing, leaving and passing the lead on', async () => {
  const db = await world(['Ann', 'Bo', 'Cy']);
  const p = createParties({ db });
  await join(p, 'Ann', 'Bo', 'Cy');
  assert.equal((await p.act(who('Bo'), 'say', { m: '  hi\u0000\u202e there  ' })).ok, true);
  assert.deepEqual(p.view(who('Cy')).party.chat.map((l) => [l.from, l.m]), [['Bo', 'hi   there']]);
  assert.equal((await p.act(who('Bo'), 'say', { m: '   ' })).code, 'empty');
  for (let i = 1; i < PARTY.chatLimit.max; i++) await p.act(who('Bo'), 'say', { m: 'x' });
  assert.equal((await p.act(who('Bo'), 'say', { m: 'x' })).code, 'rate');
  await p.act(who('Ann'), 'kick', { username: 'cy' });
  assert.equal(names(p, 'Cy'), null);
  assert.equal((await p.act(who('Cy'), 'say', { m: 'still here?' })).code, 'none');
  await join(p, 'Ann', 'Cy');
  await p.act(who('Ann'), 'leave');
  assert.equal(p.view(who('Bo')).party.leader, 'Bo');
  await p.act(who('Bo'), 'leave');
  assert.equal(p.view(who('Cy')).party, null, 'one person alone is no party');
  await db.close();
});

test('a party has a size limit, invites run out and silent members are let go', async () => {
  const all = ['Ann', 'Bo', 'Cy', 'Di', 'Ed', 'Flo'];
  const db = await world(all);
  let t = 1000, away = new Map();
  const p = createParties({ db, now: () => t, where: () => away });
  for (const n of all.slice(1, PARTY.max)) assert.equal((await p.act(who('Ann'), 'invite', { username: n })).ok, true);
  assert.equal((await p.act(who('Ann'), 'invite', { username: 'Flo' })).code, 'full', 'open invites count');
  assert.equal((await p.act(who('Bo'), 'accept', { username: 'Ann' })).ok, true);
  t += PARTY.inviteMs + 1;
  away = new Map([['id_Ann', { match: { id: 'main', name: 'Public match', team: 0 } }]]);
  p.view(who('Bo'));
  assert.deepEqual(p.view(who('Cy')).invites, []);
  assert.equal((await p.act(who('Cy'), 'accept', { username: 'Ann' })).code, 'gone');
  assert.deepEqual(names(p, 'Bo'), ['Ann', 'Bo'], 'Ann is in a battle, so stays without asking');
  away = new Map();
  t += PARTY.sweepMs + 1;
  assert.equal(names(p, 'Bo'), null, 'Ann is gone and Bo is alone');
  await db.close();
});

// ---------------------------------------------------------------- seating

function lobbyWith(parties, over = {}) {
  const lobby = createLobby({ cfg: loadConfig({}, { soldiers: 4, restartDelay: 0, spectateAddressLock: false, ...over }) });
  lobby.setParties(parties);
  lobby.ensureMain();
  return lobby;
}
let addr = 1;
function seat(lobby, name, extra = {}, account = who(name)) {
  const c = { addr: `10.2.0.${addr++}`, account, join: null, entry: null, client: null, msgs: [] };
  c.send = (m) => c.msgs.push(m);
  lobby.route(c, { t: 'join', name, race: 'terran', role: 'soldier', ...extra });
  return c;
}
/** A stand-in for createParties().of: one party of the given names. */
const fixed = (...members) => ({ of: (id) => (members.some((n) => `id_${n}` === id) ? { id: 1, members: members.map((n) => `id_${n}`) } : null) });
const side = (c) => c.client.player.team;

test('party members land on one side and in one squad, whatever side they asked for', () => {
  const lobby = lobbyWith(fixed('Ann', 'Bo', 'Cy'));
  const ann = seat(lobby, 'Ann', { team: 1 });
  const bo = seat(lobby, 'Bo', { team: 0 });
  const cy = seat(lobby, 'Cy');
  assert.deepEqual([side(ann), side(bo), side(cy)], [1, 1, 1]);
  const squad = lobby.main.match.squads.of;
  assert.equal(squad(bo.client.player), squad(ann.client.player));
  assert.equal(squad(cy.client.player), squad(ann.client.player));
});

test('seats beside a party are kept for the rest of it, and given up rather than turn somebody away', () => {
  const lobby = lobbyWith(fixed('Ann', 'Bo', 'Cy'));
  const ann = seat(lobby, 'Ann', { team: 0 });
  // Two seats of the four are kept for Bo and Cy, so only one stranger fits beside Ann.
  const others = ['p1', 'p2', 'p3', 'p4'].map((n) => seat(lobby, n, { team: 0 }, null));
  assert.deepEqual(others.map(side), [0, 1, 1, 1]);
  assert.deepEqual([side(seat(lobby, 'Bo')), side(seat(lobby, 'Cy'))], [0, 0]);
  assert.equal(side(ann), 0);

  const small = lobbyWith(fixed('Ann', 'Bo'), { soldiers: 2 });
  seat(small, 'Ann', { team: 0 });
  const strangers = ['q1', 'q2', 'q3'].map((n) => seat(small, n, { team: 1 }, null));
  assert.equal(strangers.every((c) => c.client?.player), true, 'the kept seat goes to the last stranger');
  const bo = seat(small, 'Bo');
  assert.equal(bo.entry, null, 'and the match is then full');
});

test('a party whose side is full is told, and a full side still sends a member across', () => {
  const lobby = lobbyWith(fixed('Ann', 'Bo'), { soldiers: 2 });
  seat(lobby, 'p1', { team: 0 }, null);
  const ann = seat(lobby, 'Ann', { team: 0 });
  const bo = seat(lobby, 'Bo');
  assert.deepEqual([side(ann), side(bo)], [0, 1]);
  assert.ok(bo.msgs.some((m) => m.t === 'sys' && /party's side is full/.test(m.m)));
});

test('a party stays on its side when the public battle restarts', () => {
  const lobby = lobbyWith(fixed('Ann', 'Bo'));
  const ann = seat(lobby, 'Ann'), bo = seat(lobby, 'Bo');
  assert.equal(ann.join.team, side(ann));
  assert.equal(bo.join.team, side(ann));
});

// ---------------------------------------------------------------- HTTP

test('the API: sign in, invite, accept, see the leader\'s battle, and a ban ends membership', async () => {
  const cfg = loadConfig({}, { port: 0, db: { url: path.join(tmp, 'api.db') }, soldiers: 4, feedbackDir: tmp, replaysDir: tmp, admins: [] });
  const app = await createApp(cfg, { prod: true, staticDir: tmp, log: createLogger(() => {}), quiet: true });
  const port = await app.start();
  const url = `http://localhost:${port}`;
  const call = async (token, p, body) => {
    const r = await fetch(url + p, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body && JSON.stringify(body) });
    return { status: r.status, json: await r.json() };
  };
  try {
    assert.equal((await call(null, '/api/party')).status, 401);
    const account = async (username) => (await call(null, '/api/register', { username, password: 'a long test pass 42' })).json.token;
    const ann = await account('Ann'), bo = await account('Bob');
    await call(ann, '/api/friends', { op: 'add', username: 'Bob' });
    await call(bo, '/api/friends', { op: 'add', username: 'Ann' });
    assert.equal((await call(ann, '/api/party', { op: 'nonsense' })).status, 422);
    assert.equal((await call(ann, '/api/party', { op: '__proto__' })).status, 422);
    assert.equal((await call(ann, '/api/party', { op: 'invite', username: 'Bob' })).status, 200);
    assert.equal((await call(bo, '/api/party', { op: 'accept', username: 'Ann' })).json.party.leader, 'Ann');
    assert.equal((await call(bo, '/api/party', { op: 'invite', username: 'Ann' })).status, 409);
    const c = { addr: '10.3.0.1', account: null, join: null, entry: null, client: null, send() {} };
    c.account = { id: (await app.db.get('SELECT id FROM accounts WHERE username = ?', ['Ann'])).id, username: 'Ann' };
    app.lobby.route(c, { t: 'join', name: 'Ann', race: 'terran', role: 'soldier', team: 1 });
    assert.deepEqual((await call(bo, '/api/party')).json.battle, { id: 'main', name: 'Public match', team: 1, who: 'Ann' });
    assert.equal((await call(ann, '/api/party')).json.battle, null, 'Ann is already there');
    app.cfg.admins.push('bob');
    assert.equal((await call(bo, '/api/admin/ban', { username: 'Ann', days: 1, reason: 'test' })).status, 200);
    assert.equal((await call(bo, '/api/party')).json.party, null, 'a banned account is out of the party');
  } finally { await app.stop(); }
});

// ---------------------------------------------------------------- the page

test('the Play page card and the Invite button', () => {
  assert.equal(partyCard(EMPTY), null);
  assert.equal(partyCard({ ...EMPTY, invites: ['Ann'] }).kind, 'invite');
  const party = { leader: 'Ann', you: 'Bo', members: [{ username: 'Ann' }, { username: 'Bo' }], invited: ['Cy'], chat: [] };
  assert.deepEqual(partyCard({ ...EMPTY, party, battle: { id: 'main', name: 'Public match', team: 1, who: 'Ann' } }).join, { id: 'main', team: 1 });
  assert.match(partyCard({ ...EMPTY, party }).title, /Ann/);
  assert.equal(canInvite(EMPTY, 'Cy'), true);
  assert.equal(canInvite({ ...EMPTY, party }, 'Di'), false, 'only the leader');
  const mine = { ...EMPTY, party: { ...party, you: 'Ann' } };
  assert.deepEqual(['Bo', 'Cy', 'Di'].map((n) => canInvite(mine, n)), [false, false, true]);
});

test('the controller polls while signed in, hides muted lines and forgets on sign-out', async () => {
  let name = null, changed = () => {};
  const line = (n, from) => ({ n, from, m: 'hi' });
  const account = {
    state: () => ({ username: name }), onChange: (f) => { changed = f; },
    get: async () => ({ ok: true, json: { party: { leader: 'Ann', you: 'Bo', members: [], invited: [], chat: [line(1, 'Ann'), line(2, 'Rude')] }, invites: [], battle: null } }),
    post: async () => ({ ok: false, json: { error: 'No' } }),
  };
  const ctl = createParty(account, { setTimer: () => 1, clearTimer: () => {}, mutes: { has: (n) => n === 'Rude' } });
  name = 'Bo';
  changed();
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(ctl.state().party.chat.map((l) => l.from), ['Ann']);
  assert.deepEqual(await ctl.act('say', { m: 'x' }), { ok: false, message: 'No' });
  name = null;
  changed();
  assert.deepEqual(ctl.state(), EMPTY);
});
