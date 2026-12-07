// R0.8: the feedback endpoint: validation, size caps, rotation, no personal fields stored, rate limiting.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { validateFeedback, createStore } from '../server/feedback.js';
import { createApp } from '../server/app.js';
import { loadConfig } from '../server/config.js';
import { createLogger } from '../server/log.js';
import { FEEDBACK } from '../server/limits-data.js';
import { feedbackPayload, collectDiagnostics, pushRing } from '../client/src/feedback-data.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-fb-'));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test('validation: category and text are required, unknown fields are dropped', () => {
  assert.equal(validateFeedback(null).ok, false);
  assert.equal(validateFeedback([]).ok, false);
  assert.equal(validateFeedback({ category: 'nope', text: 'hello there' }).ok, false);
  assert.equal(validateFeedback({ category: 'bug', text: '  ' }).ok, false);
  assert.equal(validateFeedback({ category: 'bug', text: 'a' }).ok, false);
  const v = validateFeedback({ category: 'idea', text: ' More maps please ', ip: '9.9.9.9', name: 'Zed', chat: 'hi', headers: { a: 1 } });
  assert.equal(v.ok, true);
  assert.deepEqual(v.record, { category: 'idea', text: 'More maps please' });
});

test('validation: caps on text, contact, errors and notes; control characters removed', () => {
  const v = validateFeedback({
    category: 'bug', text: `ab\u0000c${'x'.repeat(5000)}`, contact: 'c'.repeat(500),
    diag: {
      version: 'v1', ua: 'u'.repeat(1000), quality: 'high', seed: 12.9,
      errors: Array.from({ length: 50 }, (_, i) => `err ${i} ${'e'.repeat(1000)}`), notes: Array.from({ length: 12 }, (_, i) => `note ${i}`),
      chat: 'secret', name: 'Zed', ip: '1.1.1.1',
    },
  });
  assert.equal(v.ok, true);
  const r = v.record;
  assert.equal(r.text.length, FEEDBACK.maxText);
  assert.ok(!r.text.includes('\u0000'));
  assert.equal(r.contact.length, FEEDBACK.maxContact);
  assert.equal(r.diag.ua.length, FEEDBACK.maxUa);
  assert.equal(r.diag.seed, 12);
  assert.equal(r.diag.errors.length, FEEDBACK.maxErrors);
  assert.ok(r.diag.errors.at(-1).startsWith('err 49'), 'the newest errors are kept');
  assert.ok(r.diag.errors.every((e) => e.length <= FEEDBACK.maxErrorLen));
  assert.deepEqual(r.diag.notes, ['note 7', 'note 8', 'note 9', 'note 10', 'note 11']);
  assert.deepEqual(Object.keys(r.diag).sort(), ['errors', 'notes', 'quality', 'seed', 'ua', 'version']);
});

test('the store appends JSON lines and rotates at the size cap, keeping a fixed number of files', () => {
  const dir = path.join(tmp, 'rot');
  const store = createStore({ dir, maxFileBytes: 300, keepFiles: 3 });
  for (let i = 0; i < 30; i++) store.append({ id: String(i), text: 'y'.repeat(60) });
  const files = fs.readdirSync(dir).sort();
  assert.deepEqual(files, ['feedback.jsonl', 'feedback.jsonl.1', 'feedback.jsonl.2']);
  for (const f of files) {
    assert.ok(fs.statSync(path.join(dir, f)).size <= 300);
    for (const line of fs.readFileSync(path.join(dir, f), 'utf8').trim().split('\n')) JSON.parse(line);
  }
  const newest = JSON.parse(fs.readFileSync(path.join(dir, 'feedback.jsonl'), 'utf8').trim().split('\n').at(-1));
  assert.equal(newest.id, '29');
});

async function boot(over = {}) {
  const lines = [];
  const dir = fs.mkdtempSync(path.join(tmp, 'app-'));
  const cfg = loadConfig({}, { port: 0, soldiers: 2, feedbackDir: dir, ...over });
  const app = await createApp(cfg, { prod: true, staticDir: path.join(tmp, 'none'), log: createLogger({ write: (l) => lines.push(l) }), quiet: true });
  const port = await app.start();
  const post = (body, raw) => fetch(`http://127.0.0.1:${port}/feedback`, { method: 'POST', headers: { 'content-type': 'application/json', 'user-agent': 'SecretAgent/1', 'x-forwarded-for': '8.8.8.8' }, body: raw ?? JSON.stringify(body) });
  const stored = () => { try { return fs.readFileSync(path.join(dir, 'feedback.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };
  return { app, post, stored, lines, dir, port };
}

test('POST /feedback stores a report, answers with an id, and keeps no personal fields', async () => {
  const s = await boot();
  try {
    const r = await s.post({ category: 'bug', text: 'The map flickers near the east ridge.', contact: 'me@example.test', diag: { version: 'Release 0 · v0.1.0', seed: 1001, errors: ['TypeError: x'] }, name: 'Zed', ip: '3.3.3.3' });
    assert.equal(r.status, 200);
    const j = await r.json();
    assert.equal(j.ok, true);
    const [rec] = s.stored();
    assert.equal(rec.id, j.id);
    assert.deepEqual(Object.keys(rec).sort(), ['category', 'contact', 'diag', 'id', 'text', 'ts']);
    const raw = fs.readFileSync(path.join(s.dir, 'feedback.jsonl'), 'utf8');
    assert.ok(!/SecretAgent|8\.8\.8\.8|127\.0\.0\.1|3\.3\.3\.3|Zed/.test(raw), 'no request headers, addresses or names in the file');
    assert.ok(!/SecretAgent|8\.8\.8\.8|127\.0\.0\.1|@/.test(s.lines.join('\n')), 'nor in the log (the contact is never logged)');
  } finally { await s.app.stop(); }
});

test('POST /feedback: bad input is refused with a reason and nothing is stored', async () => {
  const s = await boot();
  try {
    assert.equal((await s.post({ category: 'bug', text: '' })).status, 400);
    assert.equal((await s.post(null, 'not json')).status, 400);
    const big = await s.post({ category: 'bug', text: 'x'.repeat(FEEDBACK.maxBodyBytes + 100) });
    assert.equal(big.status, 413);
    assert.match((await big.json()).error, /too long/);
    const get = await fetch(`http://127.0.0.1:${s.port}/feedback`);
    assert.equal(get.status, 405);
    assert.deepEqual(s.stored(), []);
  } finally { await s.app.stop(); }
});

test('POST /feedback: rate limited per address, and switched off with DISABLE_FEEDBACK', async () => {
  const s = await boot();
  try {
    const codes = [];
    for (let i = 0; i < FEEDBACK.perAddress + 2; i++) codes.push((await s.post({ category: 'idea', text: `idea number ${i}` })).status);
    assert.deepEqual(codes, [...Array(FEEDBACK.perAddress).fill(200), 429, 429]);
    assert.equal(s.stored().length, FEEDBACK.perAddress);
  } finally { await s.app.stop(); }
  const off = await boot({ feedbackEnabled: false });
  try { assert.equal((await off.post({ category: 'bug', text: 'hello there' })).status, 503); } finally { await off.app.stop(); }
});

test('client payload: diagnostics are attached only when asked, and carry no chat or names', () => {
  const env = { version: 'Release 0 · v0.1.0', ua: 'UA/1', quality: 'high', seed: 7, errors: ['e1', 'e2'], notes: ['n1'] };
  const off = feedbackPayload({ category: 'bug', text: 'hi there', contact: '', attach: false }, env);
  assert.equal(off.diag, undefined);
  assert.equal(off.contact, undefined, 'an empty contact is not sent');
  const on = feedbackPayload({ category: 'bug', text: 'hi there', contact: ' a@b.test ', attach: true }, env);
  assert.deepEqual(Object.keys(on.diag).sort(), ['errors', 'notes', 'quality', 'seed', 'ua', 'version']);
  assert.equal(on.contact, 'a@b.test');
  const ring = [];
  for (let i = 0; i < 30; i++) pushRing(ring, `e${i}`, 20);
  assert.equal(ring.length, 20);
  assert.equal(ring[0], 'e10');
  const d = collectDiagnostics({ errors: ring, notes: ['a', 'b', 'c', 'd', 'e', 'f'] });
  assert.equal(d.notes.length, 5);
  assert.equal(d.errors.length, 20);
});
