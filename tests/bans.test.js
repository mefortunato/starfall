// Account bans and the admin report API (server/bans.js) through the real server module.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import WebSocket from 'ws';
import { createApp } from '../server/app.js';
import { loadConfig } from '../server/config.js';
import { createLogger } from '../server/log.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-bans-'));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const PASS = 'correct horse battery';

async function boot() {
  const cfg = loadConfig({ STARFALL_DB_URL: path.join(tmp, 'b.db'), STARFALL_ADMINS: ' Warden ' }, { port: 0, soldiers: 2, feedbackDir: path.join(tmp, 'fb') });
  const app = await createApp(cfg, { prod: true, staticDir: path.join(tmp, 'none'), log: createLogger({ write() {} }), quiet: true });
  return { app, port: await app.start() };
}

function socket(port) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  const seen = [];
  ws.on('message', (d) => seen.push(JSON.parse(d)));
  const until = async (find) => {
    for (let i = 0; i < 500; i++) { const m = seen.find(find); if (m) return m; await new Promise((r) => setTimeout(r, 10)); }
    throw new Error(`not seen; got ${[...new Set(seen.map((m) => m.t))]}`);
  };
  return { ws, seen, until, open: new Promise((r) => ws.on('open', r)), send: (m) => ws.send(JSON.stringify(m)) };
}

test('reports are read and dismissed by admins only; a ban ends the session, removes the player and refuses sign in until lifted', async () => {
  const s = await boot();
  const base = `http://127.0.0.1:${s.port}`;
  const call = async (p, { token, body } = {}) => {
    const res = await fetch(base + p, { method: body ? 'POST' : 'GET', headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body && JSON.stringify(body) });
    return { status: res.status, json: await res.json() };
  };
  const socks = [];
  try {
    const admin = (await call('/api/register', { body: { username: 'Warden', password: PASS } })).json;
    const rude = (await call('/api/register', { body: { username: 'Rude', password: PASS } })).json;
    assert.equal(admin.account.admin, true);
    assert.equal(rude.account.admin, undefined);
    for (const token of [undefined, rude.token]) {
      assert.equal((await call('/api/admin/reports', { token })).status, 404);
      assert.equal((await call('/api/admin/ban', { token, body: { username: 'Warden', days: 1 } })).status, 404);
    }

    const a = socket(s.port), b = socket(s.port);
    socks.push(a, b);
    await a.open; await b.open;
    a.send({ t: 'join', name: 'Rudeone', race: 'terran', role: 'soldier', token: rude.token });
    await a.until((m) => m.t === 'welcome');
    b.send({ t: 'join', name: 'Victim', race: 'terran', role: 'soldier' });
    await b.until((m) => m.t === 'welcome');
    a.send({ t: 'chat', m: 'something foul' });
    b.send({ t: 'social', op: 'people' });
    const people = await b.until((m) => m.t === 'social' && m.k === 'people');
    b.send({ t: 'social', op: 'report', sid: people.people.find((p) => p.name === 'Rudeone').sid, reason: 'chat', note: 'foul' });
    await b.until((m) => m.t === 'social' && m.k === 'result' && m.ok);

    const token = admin.token;
    let r = (await call('/api/admin/reports', { token })).json;
    assert.equal(r.open, 1);
    const report = r.reports[0];
    assert.equal(report.reported.account, 'Rude');
    assert.equal(report.chat[0].m, 'something foul');

    assert.equal((await call('/api/admin/reports/dismiss', { token, body: { id: report.id } })).status, 200);
    assert.equal((await call('/api/admin/reports', { token })).json.reports.length, 0);
    assert.equal((await call('/api/admin/reports?all=1', { token })).json.reports[0].review.outcome, 'dismissed');
    await call('/api/admin/reports/dismiss', { token, body: { id: report.id, dismissed: false } });
    assert.equal((await call('/api/admin/reports/dismiss', { token, body: { id: 'nope' } })).status, 404);

    assert.equal((await call('/api/admin/ban', { token, body: { username: 'Warden', days: 1 } })).status, 409);
    assert.equal((await call('/api/admin/ban', { token, body: { username: 'Nobody', days: 1 } })).status, 404);
    assert.equal((await call('/api/admin/ban', { token, body: { username: 'rude', days: -1 } })).status, 422);
    const banned = await call('/api/admin/ban', { token, body: { username: 'rude', days: 7, reason: 'Foul chat', reportId: report.id } });
    assert.equal(banned.status, 200);

    assert.equal((await a.until((m) => m.t === 'lobby' && m.k === 'left')).why, 'kicked');
    assert.equal((await call('/api/me', { token: rude.token })).status, 401);
    const login = await call('/api/login', { body: { username: 'Rude', password: PASS } });
    assert.equal(login.status, 403);
    assert.match(login.json.error, /banned until .*Reason: Foul chat/);
    assert.equal((await call('/api/login', { body: { username: 'Rude', password: 'wrong password!' } })).status, 401); // no hint without the password

    // Back on the same address as a guest: not into the match they were removed from.
    const c = socket(s.port);
    socks.push(c);
    await c.open;
    c.send({ t: 'join', name: 'Rudeagain', race: 'terran', role: 'soldier', token: rude.token });
    assert.equal((await c.until((m) => m.t === 'lobby' && m.k === 'err')).code, 'kicked');

    r = (await call('/api/admin/reports?all=1', { token })).json;
    assert.equal(r.reports[0].review.outcome, 'banned');
    assert.equal(r.reports[0].banned, true);
    assert.equal((await call('/api/admin/bans', { token })).json.bans[0].username, 'Rude');

    assert.equal((await call('/api/admin/unban', { token, body: { username: 'Rude' } })).status, 200);
    assert.equal((await call('/api/admin/unban', { token, body: { username: 'Rude' } })).status, 409);
    assert.equal((await call('/api/login', { body: { username: 'Rude', password: PASS } })).status, 200);
  } finally {
    for (const x of socks) x.ws.close();
    await s.app.stop();
  }
});
