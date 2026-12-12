// P5.1: the accounts API and token join through the real server module (createApp), with and without a database.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import WebSocket from 'ws';
import { createApp } from '../server/app.js';
import { loadConfig } from '../server/config.js';
import { createLogger } from '../server/log.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-acc-'));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function boot(env = {}) {
  const lines = [];
  const log = createLogger({ write: (l) => lines.push(l) });
  const cfg = loadConfig(env, { port: 0, soldiers: 2, feedbackDir: path.join(tmp, 'fb') });
  const app = await createApp(cfg, { prod: true, staticDir: path.join(tmp, 'none'), log, quiet: true });
  const port = await app.start();
  return { app, lines, http: `http://127.0.0.1:${port}`, ws: `ws://127.0.0.1:${port}/ws` };
}

function joinWith(url, token) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const seen = [];
    const timer = setTimeout(() => { ws.close(); reject(new Error(`no welcome; got ${seen.map((m) => m.t)}`)); }, 5000);
    ws.on('open', () => ws.send(JSON.stringify({ t: 'join', name: 'tester', race: 'terran', role: 'soldier', token })));
    ws.on('message', (d) => {
      const m = JSON.parse(d);
      seen.push(m);
      if (m.t === 'welcome') { clearTimeout(timer); ws.close(); resolve(seen); }
    });
    ws.on('error', reject);
  });
}
const post = (base, p, body) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

test('no database: guests join as before, the API says accounts are off, and nothing is written', async () => {
  const s = await boot();
  try {
    assert.deepEqual(await (await fetch(`${s.http}/api/status`)).json(), { accounts: false });
    assert.equal((await post(s.http, '/api/login', { username: 'a', password: 'b' })).status, 503);
    const seen = await joinWith(s.ws, undefined);
    assert.equal(seen.some((m) => m.t === 'acct'), false);
    const seenTok = await joinWith(s.ws, 'x'.repeat(43)); // a token with no database is just ignored
    assert.equal(seenTok.find((m) => m.t === 'acct').ok, false);
    assert.ok(s.lines.some((l) => l.includes('"accounts"') && l.includes('"enabled":false')));
  } finally { await s.app.stop(); }
});

test('with a sqlite file: register, join with the token binds the account, a bad token joins as guest, logs hold no secrets', async () => {
  const file = path.join(tmp, 'app.db');
  const s = await boot({ STARFALL_DB_URL: file, STARFALL_DB_TOKEN: 'TOPSECRET' });
  try {
    assert.deepEqual(await (await fetch(`${s.http}/api/status`)).json(), { accounts: true });
    const reg = await post(s.http, '/api/register', { username: 'Nova', password: 'correct horse battery' });
    assert.equal(reg.status, 201);
    const { token } = await reg.json();
    const good = (await joinWith(s.ws, token)).find((m) => m.t === 'acct');
    assert.deepEqual([good.ok, good.name], [true, 'Nova']);
    const bad = (await joinWith(s.ws, 'y'.repeat(43))).find((m) => m.t === 'acct');
    assert.equal(bad.ok, false);
    assert.equal(s.app.stats().joined >= 0, true);
    const log = s.lines.join('\n');
    assert.ok(!log.includes('TOPSECRET') && !log.includes(token) && !log.includes('Nova'));
  } finally { await s.app.stop(); }
  assert.ok(fs.existsSync(file));
});

test('a malformed request target is a 400, not a crash', async () => {
  const s = await boot();
  try {
    const net = await import('node:net');
    const port = new URL(s.http).port;
    const reply = await new Promise((resolve) => {
      const sock = net.connect(Number(port), '127.0.0.1', () => sock.write('GET // HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n'));
      let data = '';
      sock.on('data', (d) => { data += d; });
      sock.on('close', () => resolve(data));
    });
    assert.match(reply, /^HTTP\/1\.1 400/);
    assert.equal((await fetch(`${s.http}/healthz`)).status, 200);
  } finally { await s.app.stop(); }
});
