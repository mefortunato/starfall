// L.2: the client's bounded auto-reconnect (client/src/reconnect.js, numbers in client/src/reconnect-data.js): the retry
// sequence with fake timers, then against real sockets: the server is gone, comes back, and the same name is seated again.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import WebSocket from 'ws';
import { createApp } from '../server/app.js';
import { loadConfig } from '../server/config.js';
import { createLogger } from '../server/log.js';
import { createReconnect } from '../client/src/reconnect.js';
import { RECONNECT } from '../client/src/reconnect-data.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-recon-'));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

/** Fake timers: `run()` fires the next one in order of due time. */
function fakeTimers() {
  const q = [];
  let now = 0;
  return {
    setTimer: (fn, ms) => { const t = { fn, at: now + ms }; q.push(t); return t; },
    clearTimer: (t) => { const i = q.indexOf(t); if (i >= 0) q.splice(i, 1); },
    run() { q.sort((a, b) => a.at - b.at); const t = q.shift(); if (!t) return null; now = t.at; t.fn(); return now; },
    get pending() { return q.length; },
  };
}

test('the data is a bounded list of 3 attempts with growing waits', () => {
  assert.equal(RECONNECT.delaysMs.length, 3);
  for (let i = 1; i < RECONNECT.delaysMs.length; i++) assert.ok(RECONNECT.delaysMs[i] > RECONNECT.delaysMs[i - 1]);
  assert.match(RECONNECT.tryText(2, 3), /2\/3/);
});

test('three failed attempts give up once, with no reason text', () => {
  const t = fakeTimers(), tries = [], gave = [];
  const r = createReconnect({ delays: [10, 20, 30], onAttempt: (n, total) => tries.push([n, total]), onGiveUp: (w) => gave.push(w), ...t });
  r.begin();
  for (let i = 0; i < 3; i++) { assert.ok(t.run() !== null); r.failed(); }
  assert.deepEqual(tries, [[1, 3], [2, 3], [3, 3]]);
  assert.deepEqual(gave, ['']);
  assert.equal(r.active, false);
  assert.equal(t.pending, 0);
  r.failed(); // a late close report changes nothing
  assert.deepEqual(gave, ['']);
});

test('success stops the sequence; cancel stops it too; a refusal reason ends it at once', () => {
  let t = fakeTimers(), tries = 0, gave = [];
  let r = createReconnect({ delays: [10, 20, 30], onAttempt: () => tries++, onGiveUp: (w) => gave.push(w), ...t });
  r.begin(); t.run(); r.failed(); t.run(); r.succeeded();
  assert.equal(tries, 2); assert.equal(t.pending, 0); assert.equal(r.active, false); assert.deepEqual(gave, []);

  t = fakeTimers(); tries = 0;
  r = createReconnect({ delays: [10, 20, 30], onAttempt: () => tries++, onGiveUp: (w) => gave.push(w), ...t });
  r.begin(); r.cancel();
  assert.equal(t.pending, 0); assert.equal(tries, 0);

  t = fakeTimers(); gave = [];
  r = createReconnect({ delays: [10, 20, 30], onAttempt: () => {}, onGiveUp: (w) => gave.push(w), ...t });
  r.begin(); t.run(); r.failed('The server is full.');
  assert.deepEqual(gave, ['The server is full.']);
  assert.equal(t.pending, 0);
});

async function boot(port = 0) {
  const lines = [];
  const log = createLogger({ write: (l) => lines.push(l) });
  const cfg = loadConfig({}, { port, soldiers: 2, feedbackDir: path.join(tmp, 'fb'), perAddressConnections: 100, connectBurst: 500 });
  const app = await createApp(cfg, { prod: true, staticDir: path.join(tmp, 'none'), log, quiet: true });
  const p = await app.start();
  return { app, port: p };
}

/** One connection attempt as the client makes it: join with the name, report `welcome` or the close. */
function attempt(port, name, done) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  let ended = false;
  const end = (fn) => { if (!ended) { ended = true; fn(); } };
  ws.on('open', () => ws.send(JSON.stringify({ t: 'join', name, race: 'terran', role: 'soldier', deploy: true, team: 0 })));
  ws.on('message', (d) => { const m = JSON.parse(d); if (m.t === 'welcome') end(() => done.welcome(ws)); else if (m.t === 'refused') done.refused = m.m; });
  ws.on('error', () => {});
  ws.on('close', () => end(() => done.closed(done.refused || '')));
}

test('the server comes back: a later attempt rejoins with the same name and the seat is not doubled', async () => {
  const first = await boot();
  const port = first.port;
  await first.app.stop(); // the server is gone (a refusal reason would end the retries, so only the later attempts matter here)
  let second = null, welcomed = null, failures = 0;
  const result = await new Promise((resolve, reject) => {
    const r = createReconnect({
      delays: [20, 300, 600],
      onAttempt: () => attempt(port, 'Rejoiner', { welcome: (ws) => { r.succeeded(); welcomed = ws; resolve('welcomed'); }, closed: (why) => { failures++; r.failed(why); } }),
      onGiveUp: () => resolve('gave up'),
    });
    r.begin();
    setTimeout(async () => { try { second = await boot(port); } catch (e) { reject(e); } }, 120); // after attempt 1 has failed, before attempt 2
    setTimeout(() => reject(new Error('timeout')), 5000);
  });
  try {
    assert.equal(result, 'welcomed');
    assert.ok(failures >= 1, 'the first attempt failed while the server was away');
    const humans = [...second.app.match.players.values()].filter((p) => !p.bot);
    assert.equal(humans.length, 1);
    assert.equal(humans[0].name, 'Rejoiner');
  } finally { welcomed?.close(); await second?.app.stop(); }
});

test('the server never comes back: three attempts, then the menu message path (give up)', async () => {
  const s = await boot();
  const port = s.port;
  await s.app.stop();
  let tries = 0;
  const result = await new Promise((resolve) => {
    const r = createReconnect({
      delays: [10, 20, 30],
      onAttempt: () => { tries++; attempt(port, 'Rejoiner', { welcome: () => resolve('welcomed'), closed: (why) => r.failed(why) }); },
      onGiveUp: (why) => resolve(`gave up:${why}`),
    });
    r.begin();
  });
  assert.equal(result, 'gave up:');
  assert.equal(tries, 3);
});
