// WebSocket compression (permessage-deflate) on the game socket: on by default, switchable off, actually shrinks the
// snapshot stream, and the message size cap still holds for compressed messages (no decompression bombs).
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import WebSocket from 'ws';
import { createApp } from '../server/app.js';
import { loadConfig } from '../server/config.js';
import { createLogger } from '../server/log.js';
import { LIMITS } from '../server/limits-data.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-wsz-'));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function boot(over = {}) {
  const lines = [];
  const log = createLogger({ write: (l) => lines.push(l) });
  const cfg = loadConfig({}, { port: 0, soldiers: 2, feedbackDir: path.join(tmp, 'fb'), ...over });
  const app = await createApp(cfg, { prod: true, staticDir: path.join(tmp, 'none'), log, quiet: true });
  const port = await app.start();
  return { app, lines, url: `ws://127.0.0.1:${port}/ws` };
}

/** Joins as a soldier and counts, for `ms`, the bytes on the wire against the bytes of the decoded messages. */
async function measure(url, ms = 1500) {
  const ws = new WebSocket(url); // the ws client offers permessage-deflate, like browsers do
  ws.on('error', () => {});
  await new Promise((r) => ws.on('open', r));
  let wire = 0, decoded = 0, snaps = 0;
  ws._socket.on('data', (d) => { wire += d.length; });
  ws.on('message', (d) => { decoded += d.length; if (JSON.parse(d).t === 'snap') snaps++; });
  ws.send(JSON.stringify({ t: 'join', name: 'probe', race: 'terran', role: 'soldier' }));
  await new Promise((r) => setTimeout(r, ms));
  const extensions = ws.extensions;
  ws.close();
  return { wire, decoded, snaps, extensions };
}

test('the env switch is read: WS_COMPRESSION', () => {
  assert.equal(LIMITS.wsCompression, true);
  assert.equal(loadConfig({}).wsCompression, true);
  assert.equal(loadConfig({ WS_COMPRESSION: '0' }).wsCompression, false);
  assert.equal(loadConfig({ WS_COMPRESSION: 'false' }).wsCompression, false);
  assert.equal(loadConfig({ WS_COMPRESSION: '1' }).wsCompression, true);
  assert.equal(loadConfig({ WS_COMPRESSION: '' }).wsCompression, true);
});

test('on by default: permessage-deflate is negotiated and the snapshot stream shrinks', async () => {
  const s = await boot();
  try {
    const r = await measure(s.url);
    assert.match(r.extensions, /permessage-deflate/);
    assert.ok(r.snaps >= 10, `expected snapshots, got ${r.snaps}`);
    // A whole match measured ~87% smaller; the first second (welcome + first snapshots) still compresses well past half.
    assert.ok(r.wire < r.decoded * 0.5, `wire ${r.wire} B vs decoded ${r.decoded} B`);
    assert.ok(s.lines.some((l) => /"ev":"start"/.test(l) && /"compression":true/.test(l)), 'start log says compression is on');
  } finally { await s.app.stop(); }
});

test('WS_COMPRESSION=0: nothing is negotiated and the wire carries the plain messages', async () => {
  const s = await boot({ wsCompression: false });
  try {
    const r = await measure(s.url);
    assert.equal(r.extensions, '');
    assert.ok(r.snaps >= 10);
    assert.ok(r.wire >= r.decoded, `wire ${r.wire} B vs decoded ${r.decoded} B`);
    assert.ok(s.lines.some((l) => /"ev":"start"/.test(l) && /"compression":false/.test(l)));
  } finally { await s.app.stop(); }
});

test('the size cap applies to the inflated size: a tiny compressed bomb still closes the socket (1009)', async () => {
  const s = await boot({ maxMessageBytes: 1024 });
  try {
    const ws = new WebSocket(s.url);
    ws.on('error', () => {});
    const closed = new Promise((r) => ws.on('close', r));
    await new Promise((r) => ws.on('open', r));
    assert.match(ws.extensions, /permessage-deflate/);
    const bomb = 'x'.repeat(200_000); // deflates to a few hundred bytes, inflates far past the 1 KB cap
    ws.send(bomb, { compress: true });
    assert.equal(await closed, 1009);
  } finally { await s.app.stop(); }
});
