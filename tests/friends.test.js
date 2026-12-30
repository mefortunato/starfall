// The friends list: the rules (server/friends.js), presence from the lobby, the HTTP API and "Add friend" from inside a match,
// through the real server module; plus the page's pure half.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import WebSocket from 'ws';
import { createApp } from '../server/app.js';
import { loadConfig } from '../server/config.js';
import { createLogger } from '../server/log.js';
import { openStorage } from '../server/storage/index.js';
import { createFriends } from '../server/friends.js';
import { FRIENDS } from '../server/account-data.js';
import { friendRows } from '../client/src/friends.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-friends-'));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function world(names) {
  const db = await openStorage({ url: ':memory:' });
  for (const n of names) await db.run('INSERT INTO accounts (id, username, username_lower, pass_hash, created_at, last_login_at) VALUES (?, ?, ?, ?, 0, 0)', [`id_${n}`, n, n.toLowerCase(), 'x']);
  return db;
}
const names = (l) => ({ friends: l.friends.map((f) => f.username), incoming: l.incoming, outgoing: l.outgoing });

test('a request needs an answer; accepting, declining and removing', async () => {
  const db = await world(['Ann', 'Bo']);
  const f = createFriends({ db });
  assert.equal((await f.add('id_Ann', 'bo')).ok, true, 'names match whatever the case');
  assert.equal((await f.add('id_Ann', 'Bo')).ok, true, 'asking twice is harmless');
  assert.deepEqual(names(await f.list('id_Ann')), { friends: [], incoming: [], outgoing: ['Bo'] });
  assert.deepEqual(names(await f.list('id_Bo')), { friends: [], incoming: ['Ann'], outgoing: [] });
  assert.match((await f.add('id_Bo', 'Ann')).m, /now friends/);
  assert.deepEqual(names(await f.list('id_Ann')), { friends: ['Bo'], incoming: [], outgoing: [] });
  await f.remove('id_Bo', 'Ann');
  assert.deepEqual(names(await f.list('id_Ann')), { friends: [], incoming: [], outgoing: [] });
  assert.equal((await f.add('id_Ann', 'Ann')).code, 'self');
  assert.equal((await f.add('id_Ann', 'Nobody')).code, 'unknown');
  assert.equal((await f.add('id_Ann', { $: 1 })).code, 'unknown');
  await db.close();
});

test('only friends learn where somebody is; online fades to offline', async () => {
  const db = await world(['Ann', 'Bo', 'Cy']);
  let t = 1000, asked = [];
  const match = { id: 'main', name: 'Public match', team: 1 };
  const f = createFriends({ db, now: () => t, where: (ids) => { asked = [...ids]; return new Map(ids.has('id_Bo') ? [['id_Bo', { match }]] : []); } });
  await f.add('id_Ann', 'Bo');
  await f.add('id_Ann', 'Cy');
  await f.list('id_Ann');
  assert.deepEqual(asked, [], 'a request alone shows nothing');
  await f.add('id_Bo', 'Ann');
  await f.add('id_Cy', 'Ann');
  await f.list('id_Cy');
  assert.deepEqual((await f.list('id_Ann')).friends, [{ username: 'Bo', status: 'match', match }, { username: 'Cy', status: 'online' }]);
  t += FRIENDS.onlineMs + 1;
  assert.equal((await f.list('id_Ann')).friends[1].status, 'offline');
  await db.close();
});

test('limits: a full inbox and too many changes', async () => {
  const many = Array.from({ length: FRIENDS.maxIncoming + 1 }, (_, i) => `p${i}`);
  const db = await world(['Ann', ...many]);
  const f = createFriends({ db });
  for (const n of many.slice(0, -1)) assert.equal((await f.add(`id_${n}`, 'Ann')).ok, true);
  assert.equal((await f.add(`id_${many.at(-1)}`, 'Ann')).code, 'theirs');
  assert.equal((await f.add('id_Ann', many.at(-1))).ok, true, 'Ann can still ask others');
  for (let i = 1; i < FRIENDS.limit.max; i++) await f.add('id_Ann', 'p0');
  assert.equal((await f.add('id_Ann', 'p1')).code, 'rate');
  await db.close();
});

/** A player in the public match; resolves once welcomed. `next(pred)` waits for a later message. */
function play(url, token, name) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url), seen = [], waiting = [];
    const timer = setTimeout(() => reject(new Error('no welcome')), 5000);
    const next = (pred) => new Promise((ok, no) => {
      const hit = seen.find(pred);
      if (hit) return ok(hit);
      const t = setTimeout(() => no(new Error('no answer')), 5000);
      waiting.push({ pred, ok: (m) => { clearTimeout(t); ok(m); } });
    });
    ws.on('open', () => ws.send(JSON.stringify({ t: 'join', name, race: 'terran', role: 'soldier', team: 1, token })));
    ws.on('message', (d) => {
      const m = JSON.parse(d);
      if (m.t === 'snap') return;
      seen.push(m);
      for (const w of waiting) if (w.pred(m)) w.ok(m);
      if (m.t === 'welcome') { clearTimeout(timer); resolve({ ws, next, send: (x) => ws.send(JSON.stringify(x)) }); }
    });
    ws.on('error', reject);
  });
}

test('through the server: the API, a friend in a match, and Add friend from the players panel', async () => {
  const cfg = loadConfig({ STARFALL_DB_URL: path.join(tmp, 'f.db') }, { port: 0, soldiers: 2, feedbackDir: path.join(tmp, 'fb') });
  const app = await createApp(cfg, { prod: true, staticDir: path.join(tmp, 'none'), log: createLogger({ write: () => {} }), quiet: true });
  const port = await app.start();
  const open = [];
  try {
    const http = `http://127.0.0.1:${port}`;
    const call = async (url, token, body) => {
      const res = await fetch(http + url, { method: body ? 'POST' : 'GET', headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body && JSON.stringify(body) });
      return { status: res.status, ...(await res.json()) };
    };
    const register = async (username) => (await call('/api/register', null, { username, password: 'correct horse battery' })).token;
    const ann = await register('Ann'), bo = await register('Bob');
    assert.equal((await call('/api/friends')).status, 401);
    assert.equal((await call('/api/friends', ann, { op: 'add', username: 'nobody' })).status, 404);
    assert.equal((await call('/api/friends', ann, { op: 'block', username: 'Bob' })).status, 422);

    for (const [token, name] of [[ann, 'Skipper'], [bo, 'Buddy']]) open.push(await play(`ws://127.0.0.1:${port}/ws`, token, name));
    open[0].send({ t: 'social', op: 'people' });
    const view = await open[0].next((m) => m.t === 'social' && m.k === 'people');
    const them = view.people.find((p) => p.name === 'Buddy');
    assert.equal(them.befriend, true);
    assert.equal(view.people.find((p) => p.name === 'Skipper').befriend, undefined);
    open[0].send({ t: 'social', op: 'friend', sid: them.sid });
    assert.match((await open[0].next((m) => m.t === 'social' && m.k === 'result')).m, /request sent to Bob/);

    assert.deepEqual((await call('/api/friends', bo)).incoming, ['Ann']);
    const done = await call('/api/friends', bo, { op: 'add', username: 'Ann' });
    assert.deepEqual(done.friends, [{ username: 'Ann', status: 'match', match: { id: 'main', name: 'Public match', team: 1 } }]);

    await call('/api/friends', ann); // (her menu asking: what keeps her "online")
    open[0].ws.close();
    await new Promise((r) => setTimeout(r, 200));
    assert.equal((await call('/api/friends', bo)).friends[0].status, 'online', 'out of the match, and seen a moment ago');
  } finally {
    for (const p of open) p.ws.close();
    await app.stop();
  }
});

test('the page lists who you can join first', () => {
  const rows = friendRows([{ username: 'z', status: 'offline' }, { username: 'b', status: 'online' }, { username: 'c', status: 'match', match: { id: 'main', name: 'Public match', team: 0 } }]);
  assert.deepEqual(rows.map((r) => r.name), ['c', 'b', 'z']);
  assert.deepEqual(rows[0].join, { id: 'main', team: 0 });
  assert.match(rows[0].line, /^Playing for .+ in Public match$/);
  assert.equal(rows[1].join, null);
});
