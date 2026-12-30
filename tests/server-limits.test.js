// R0.7: the server module's public-play protections, driven directly (real sockets on a free port, no browser).
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import WebSocket from 'ws';
import { createApp } from '../server/app.js';
import { loadConfig } from '../server/config.js';
import { createLogger, clean } from '../server/log.js';
import { TokenBucket, RateTable } from '../server/limiter.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-srv-'));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function boot(over = {}) {
  const lines = [];
  const log = createLogger({ write: (l) => lines.push(l) });
  const cfg = loadConfig({}, { port: 0, soldiers: 2, feedbackDir: path.join(tmp, 'fb'), ...over });
  const app = await createApp(cfg, { prod: true, staticDir: path.join(tmp, 'none'), log, quiet: true });
  const port = await app.start();
  return { app, port, lines, url: `ws://127.0.0.1:${port}/ws`, http: `http://127.0.0.1:${port}` };
}

/** Opens a socket and records messages and the close code. */
function client(url) {
  const ws = new WebSocket(url);
  const c = { ws, msgs: [], code: null, closed: new Promise((r) => ws.on('close', (code) => { c.code = code; r(code); })) };
  ws.on('message', (d) => c.msgs.push(JSON.parse(d)));
  ws.on('error', () => {});
  c.opened = new Promise((r) => ws.on('open', r));
  c.next = (t, ms = 4000) => new Promise((resolve, reject) => {
    const end = Date.now() + ms;
    const look = () => {
      const m = c.msgs.find((x) => x.t === t);
      if (m) return resolve(m);
      if (Date.now() > end) return reject(new Error(`no ${t} message; got ${c.msgs.map((x) => x.t).join(',')}`));
      setTimeout(look, 15);
    };
    look();
  });
  return c;
}
const join = (c, name = 'tester') => c.ws.send(JSON.stringify({ t: 'join', name, race: 'terran', role: 'soldier' }));

test('/healthz reports state and no personal data', async () => {
  const s = await boot();
  try {
    const r = await fetch(`${s.http}/healthz`);
    assert.equal(r.status, 200);
    const j = await r.json();
    assert.equal(j.ok, true);
    assert.equal(j.online, true);
    assert.equal(j.maxPlayers, s.app.cfg.maxPlayers);
    assert.equal(j.matches, 1);
    assert.equal(j.maxMatches, s.app.cfg.maxMatches);
    assert.match(j.version, /^\d/);
  } finally { await s.app.stop(); }
});

test('DISABLE_ONLINE: sockets are refused with a clear message and /healthz says so', async () => {
  const s = await boot({ disableOnline: true });
  try {
    assert.equal((await (await fetch(`${s.http}/healthz`)).json()).online, false);
    const c = client(s.url);
    const m = await c.next('refused');
    assert.equal(m.reason, 'off');
    assert.match(m.m, /Online is off/);
    await c.closed;
  } finally { await s.app.stop(); }
});

test('the env switch is read: DISABLE_ONLINE=1', () => {
  assert.equal(loadConfig({ DISABLE_ONLINE: '1' }).disableOnline, true);
  assert.equal(loadConfig({}).disableOnline, false);
  assert.equal(loadConfig({ MAX_PLAYERS: '7', MSG_RATE: '10' }).maxPlayers, 7);
  assert.equal(loadConfig({ MAX_PLAYERS: 'junk' }).maxPlayers, loadConfig({}).maxPlayers);
});

test('max players: the next person to join is told the server is full', async () => {
  const s = await boot({ maxPlayers: 1 });
  try {
    const a = client(s.url); await a.opened; join(a, 'one');
    await a.next('welcome');
    const b = client(s.url); await b.opened; join(b, 'two');
    const m = await b.next('refused');
    assert.equal(m.reason, 'full');
    assert.match(m.m, /full/);
    await b.closed;
    assert.equal(a.ws.readyState, WebSocket.OPEN, 'the player already in is not affected');
    a.ws.close();
  } finally { await s.app.stop(); }
});

test('max connections and per-address connections', async () => {
  const s = await boot({ maxConnections: 2, maxPlayers: 2, perAddressConnections: 10 });
  try {
    const a = client(s.url), b = client(s.url);
    await Promise.all([a.opened, b.opened]);
    const c = client(s.url);
    assert.equal((await c.next('refused')).reason, 'full');
    a.ws.close(); b.ws.close();
  } finally { await s.app.stop(); }
  const s2 = await boot({ perAddressConnections: 2 });
  try {
    const a = client(s2.url), b = client(s2.url);
    await Promise.all([a.opened, b.opened]);
    const c = client(s2.url);
    assert.equal((await c.next('refused')).reason, 'busy');
    a.ws.close(); b.ws.close();
  } finally { await s2.app.stop(); }
});

test('connection rate: a burst of new connections from one address is refused', async () => {
  const s = await boot({ connectBurst: 2, connectPerMin: 1, perAddressConnections: 50 });
  try {
    const cs = [];
    for (let i = 0; i < 4; i++) { const c = client(s.url); await c.opened; cs.push(c); }
    await new Promise((r) => setTimeout(r, 150));
    const refused = cs.filter((c) => c.msgs.some((m) => m.t === 'refused' && m.reason === 'busy'));
    assert.equal(refused.length, 2);
    for (const c of cs) c.ws.close();
  } finally { await s.app.stop(); }
});

test('message rate: a socket that floods is dropped and then kicked', async () => {
  const s = await boot({ messageBurst: 5, messagesPerSec: 1, dropsBeforeKick: 10 });
  try {
    const c = client(s.url); await c.opened;
    for (let i = 0; i < 40; i++) c.ws.send(JSON.stringify({ t: 'ping', c: i }));
    const m = await c.next('refused');
    assert.equal(m.reason, 'rate');
    assert.equal(await c.closed, 1008);
    const pongs = c.msgs.filter((x) => x.t === 'pong').length;
    assert.ok(pongs <= 8, `only the burst was answered (${pongs})`);
  } finally { await s.app.stop(); }
});

test('a normal client rate (20 movement updates a second) is never limited', () => {
  const b = new TokenBucket(120, 60, 0);
  for (let i = 0; i < 20 * 30; i++) assert.ok(b.take(i * 50));
});

test('message size: an oversized message closes the socket (1009)', async () => {
  const s = await boot({ maxMessageBytes: 1024 });
  try {
    const c = client(s.url); await c.opened;
    c.ws.send('x'.repeat(5000));
    assert.equal(await c.closed, 1009);
  } finally { await s.app.stop(); }
});

test('clean shutdown: sockets are told, closed with 1001, and stop() resolves', async () => {
  const s = await boot();
  const a = client(s.url); await a.opened; join(a); await a.next('welcome');
  await s.app.stop();
  const m = await a.next('refused');
  assert.equal(m.reason, 'closed');
  assert.equal(await a.closed, 1001);
  await assert.rejects(fetch(`${s.http}/healthz`));
  assert.ok(s.lines.some((l) => JSON.parse(l).ev === 'stop'));
});

test('the log records match start and connection counts, never addresses, names or chat', async () => {
  const s = await boot();
  const a = client(s.url); await a.opened; join(a, 'SecretCallsign'); await a.next('welcome');
  a.ws.send(JSON.stringify({ t: 'chat', m: 'my private chat text', team: false }));
  await new Promise((r) => setTimeout(r, 200));
  s.app.log.event('connections', s.app.stats());
  a.ws.close();
  await s.app.stop();
  const text = s.lines.join('\n');
  const events = s.lines.map((l) => JSON.parse(l).ev);
  assert.ok(events.includes('start') && events.includes('match_start') && events.includes('connections'));
  assert.ok(!/SecretCallsign|private chat/.test(text), 'no names or chat');
  assert.ok(!/127\.0\.0\.1|::1|::ffff/.test(text), 'no addresses');
});

test('log.clean drops address/name/chat fields and masks address-shaped strings', () => {
  const o = clean({ ip: '1.2.3.4', name: 'x', chat: 'y', seed: 5, why: 'from 10.0.0.7 and ::ffff:10.0.0.8 and fe80::1ff:fe23:4567:890a', nested: { address: 'z', n: 1 } });
  assert.deepEqual(Object.keys(o).sort(), ['nested', 'seed', 'why']);
  assert.ok(!/\d+\.\d+\.\d+\.\d+/.test(o.why) && !/fe80/.test(o.why));
  assert.deepEqual(o.nested, { n: 1 });
});

test('RateTable stays bounded', () => {
  const t = new RateTable(1, 0.001, { maxKeys: 3 });
  assert.ok(t.take('a', 0) && t.take('b', 0) && t.take('c', 0));
  assert.equal(t.take('d', 0), false, 'a full table of active keys refuses new ones');
  assert.ok(t.size <= 3);
});

test('drain: the server stays up while a match is being played and gives up after the limit', async () => {
  const s = await boot({ drainPollMs: 20 });
  try {
    const a = client(s.url); await a.opened; join(a);
    await a.next('welcome');
    const waited = s.app.drain(200);
    assert.equal((await (await fetch(`${s.http}/healthz`)).json()).draining, true);
    assert.equal(a.ws.readyState, WebSocket.OPEN);
    assert.equal(await waited, 1, 'the time ran out with the match still going');
    a.ws.close();
  } finally { await s.app.stop(); }
});
