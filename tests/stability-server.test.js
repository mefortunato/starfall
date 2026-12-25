// R0.5: the server under real sockets (free port, no browser): disconnect mid-match, rejoin with the same name, a full
// match, junk messages and rapid join/leave. The server must stay up and the seats/bots must stay consistent.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import WebSocket from 'ws';
import { createApp } from '../server/app.js';
import { loadConfig } from '../server/config.js';
import { createLogger } from '../server/log.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-stab-'));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function boot(over = {}) {
  const lines = [];
  const log = createLogger({ write: (l) => lines.push(l) });
  const cfg = loadConfig({}, { port: 0, soldiers: 2, feedbackDir: path.join(tmp, 'fb'), perAddressConnections: 100, connectBurst: 500, ...over });
  const app = await createApp(cfg, { prod: true, staticDir: path.join(tmp, 'none'), log, quiet: true });
  const port = await app.start();
  return { app, port, lines, url: `ws://127.0.0.1:${port}/ws`, http: `http://127.0.0.1:${port}` };
}

function client(url) {
  const ws = new WebSocket(url);
  const c = { ws, msgs: [], closed: new Promise((r) => ws.on('close', (code) => r(code))) };
  ws.on('message', (d) => c.msgs.push(JSON.parse(d)));
  ws.on('error', () => {});
  c.opened = new Promise((r) => ws.on('open', r));
  c.next = (t, ms = 4000, from = 0) => new Promise((resolve, reject) => {
    const end = Date.now() + ms;
    const look = () => {
      const m = c.msgs.slice(from).find((x) => x.t === t);
      if (m) return resolve(m);
      if (Date.now() > end) return reject(new Error(`no ${t}; got ${[...new Set(c.msgs.map((x) => x.t))].join(',')}`));
      setTimeout(look, 15);
    };
    look();
  });
  c.send = (m) => ws.send(typeof m === 'string' ? m : JSON.stringify(m));
  return c;
}
const joinMsg = (name, over = {}) => ({ t: 'join', name, race: 'terran', role: 'soldier', deploy: true, ...over });
const until = async (fn, ms = 3000) => { const end = Date.now() + ms; while (!fn()) { if (Date.now() > end) throw new Error('timeout'); await new Promise((r) => setTimeout(r, 15)); } };
const players = (app) => [...app.match.players.values()];
const humans = (app) => players(app).filter((p) => !p.bot);

async function healthy(s) {
  const r = await fetch(`${s.http}/healthz`);
  assert.equal(r.status, 200, 'server still answers /healthz');
  assert.equal(s.lines.filter((l) => /"level":"error"|tick|message/i.test(l) && /error/i.test(l)).length, 0, `no logged errors: ${s.lines.filter((l) => /error/i.test(l)).join('\n')}`);
}

test('a soldier drops and rejoins with the same name: one player, bots re-balanced', async () => {
  const s = await boot();
  try {
    let a = client(s.url); await a.opened; a.send(joinMsg('Rejoiner', { team: 0 }));
    await a.next('welcome');
    await until(() => humans(s.app).length === 1);
    const botsBefore = players(s.app).filter((p) => p.bot && p.team === 0).length;
    assert.equal(botsBefore, 1, 'one bot stepped aside');
    a.ws.terminate(); // abrupt, no close frame
    await until(() => humans(s.app).length === 0);
    assert.equal(players(s.app).filter((p) => p.bot && p.team === 0).length, 2, 'a bot filled in');
    a = client(s.url); await a.opened; a.send(joinMsg('Rejoiner', { team: 0 }));
    const w = await a.next('welcome');
    assert.equal(w.players.filter((p) => p.name === 'Rejoiner').length, 1);
    await until(() => humans(s.app).length === 1);
    assert.equal(players(s.app).filter((p) => p.team === 0).length, 2);
    a.ws.close();
    await until(() => s.app.stats().open === 0);
    await healthy(s);
  } finally { await s.app.stop(); }
});

test('a commander drops: the seat frees up, the AI takes over, a new client can take it', async () => {
  const s = await boot();
  try {
    const a = client(s.url); await a.opened; a.send(joinMsg('Boss', { team: 1, role: 'commander' }));
    await a.next('welcome');
    await until(() => s.app.match.teams[1].commander !== null);
    a.send({ t: 'order', kind: 'attack', x: 5, z: 5 });
    a.send({ t: 'build', type: 'sentry', x: 1, z: 1 });
    a.ws.terminate();
    await until(() => s.app.match.teams[1].commander === null);
    const b = client(s.url); await b.opened; b.send(joinMsg('Heir', { team: 1, role: 'commander' }));
    await b.next('welcome');
    await until(() => s.app.match.teams[1].commander !== null);
    assert.equal(s.app.match.players.get(s.app.match.teams[1].commander).name, 'Heir');
    b.ws.close();
    await until(() => s.app.match.teams[1].commander === null);
    await new Promise((r) => setTimeout(r, 300)); // ticks with the AI in the seat
    await healthy(s);
  } finally { await s.app.stop(); }
});

test('a full match refuses the next joiner and keeps everyone else; a freed seat can be taken', async () => {
  const s = await boot({ maxPlayers: 2 });
  try {
    const a = client(s.url), b = client(s.url);
    await Promise.all([a.opened, b.opened]);
    a.send(joinMsg('A')); b.send(joinMsg('B'));
    await Promise.all([a.next('welcome'), b.next('welcome')]);
    const c = client(s.url); await c.opened; c.send(joinMsg('C'));
    assert.equal((await c.next('refused')).reason, 'full');
    await c.closed;
    assert.equal(humans(s.app).length, 2);
    assert.ok(!humans(s.app).some((p) => p.name === 'C'));
    a.ws.close();
    await until(() => humans(s.app).length === 1);
    const d = client(s.url); await d.opened; d.send(joinMsg('D'));
    await d.next('welcome');
    assert.equal(humans(s.app).length, 2);
    b.ws.close(); d.ws.close();
    await healthy(s);
  } finally { await s.app.stop(); }
});

test('malformed, unknown, binary and oversized messages do not hurt the server or the player', async () => {
  const s = await boot({ maxMessageBytes: 2048 });
  try {
    const a = client(s.url); await a.opened;
    for (const raw of ['', 'not json', '{', 'null', '1', '"x"', '[]', '[1,2,3]', 'true', '{"t":null}', '{"t":"nope"}', '{"t":"__proto__"}', '{"t":{"a":1}}', '{"t":"s","x":"a"}', '{"t":"build"}', '{"t":"power","x":1e999}']) a.send(raw);
    a.ws.send(Buffer.from([1, 2, 3, 4]), { binary: true });
    a.send(joinMsg('Fuzz', { team: 0 }));
    await a.next('welcome');
    for (const t of ['s', 'combat', 'target', 'sel', 'loadout', 'build', 'order', 'cmd', 'mark', 'petcmd', 'svc', 'pickup', 'recall', 'role', 'chat', 'ping']) {
      a.send({ t, x: NaN, z: 'q', id: {}, kind: [], m: 5, w: null, to: 'zz' });
      a.send({ t });
    }
    a.send({ t: 'chat', m: 'y'.repeat(1500) });
    a.send({ t: 'ping', c: 7 });
    await until(() => a.msgs.some((m) => m.t === 'pong' && m.c === 7)); // the socket is still served
    // beyond maxMessageBytes the socket is closed by ws (1009); the player is removed cleanly
    a.send({ t: 'chat', m: 'z'.repeat(5000) });
    assert.equal(await a.closed, 1009);
    await until(() => humans(s.app).length === 0);
    assert.equal(s.app.stats().open, 0);
    await healthy(s);
  } finally { await s.app.stop(); }
});

test('rapid join/leave from many sockets leaves a consistent match', async () => {
  const s = await boot({ maxPlayers: 6 });
  try {
    const cs = [];
    for (let i = 0; i < 40; i++) {
      const c = client(s.url);
      cs.push(c);
      c.ws.on('open', () => {
        c.send(joinMsg(`R${i % 4}`, { team: i % 2, role: i % 5 === 0 ? 'commander' : 'soldier' }));
        if (i % 3 === 0) c.ws.terminate(); else if (i % 3 === 1) setTimeout(() => c.ws.close(), 5 + (i % 7) * 10);
      });
      if (i % 4 === 0) await new Promise((r) => setTimeout(r, 10));
    }
    await new Promise((r) => setTimeout(r, 400));
    for (const c of cs) c.ws.terminate();
    await until(() => s.app.stats().open === 0, 5000);
    const m = s.app.match;
    assert.equal(humans(s.app).length, 0);
    assert.equal([...m.clients].filter((c) => !c.observer).length, 0); // (the spectators' tape stays: server/spectate.js)
    for (const t of m.teams) {
      assert.equal(t.commander, null, 'no orphaned commander seat');
      assert.equal(players(s.app).filter((p) => p.team === t.id && p.role === 'soldier').length, m.soldiers, 'bots filled back up');
    }
    await healthy(s);
  } finally { await s.app.stop(); }
});

test('the next match: people who are connected are re-joined, a bad join replay cannot crash the server', async () => {
  const s = await boot({ restartDelay: 0.05 });
  try {
    const a = client(s.url); await a.opened; a.send(joinMsg('Stayer', { team: 0, role: 'commander' }));
    await a.next('welcome');
    const idle = client(s.url); await idle.opened; // connected, never joined
    const seed0 = s.app.match.seed;
    s.app.match.finish(1);
    await a.next('welcome', 4000, 1); // the second welcome
    assert.notEqual(s.app.match.seed, seed0);
    assert.equal(humans(s.app).length, 1);
    assert.equal(s.app.match.teams[0].commander, humans(s.app)[0].id, 'the commander seat came with them');
    assert.equal(idle.msgs.some((m) => m.t === 'welcome'), false);
    a.ws.close(); idle.ws.close();
    await until(() => s.app.stats().open === 0);
    await healthy(s);
  } finally { await s.app.stop(); }
});

test('server stop (restart): every connected client gets `refused/closed` and then a close', async () => {
  const s = await boot();
  const a = client(s.url); await a.opened; a.send(joinMsg('Watcher'));
  await a.next('welcome');
  const idle = client(s.url); await idle.opened;
  const stopping = s.app.stop();
  const r = await a.next('refused');
  assert.equal(r.reason, 'closed');
  assert.match(r.m, /restarting/);
  assert.equal(await a.closed, 1001);
  assert.equal(await idle.closed, 1001);
  await stopping;
});
