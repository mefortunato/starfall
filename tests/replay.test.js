// Saved battles (DESIGN §17.24): the recording holds everything a spectator is told, playback draws between the kept snapshots and jumps, the
// digest and the balance report add up, and the server keeps finished battles of people only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { Match } from '../shared/game/match.js';
import { recordMatch, readReplay, createPlayback, between, blendSnaps } from '../shared/game/replay.js';
import { REPLAY, PLAYBACK } from '../shared/game/replay-data.js';
import { summarize, report, interval } from '../tools/balance-report.mjs';
import { createReplays } from '../server/replays.js';
import { createLobby } from '../server/lobby.js';
import { loadConfig } from '../server/config.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-replay-'));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const run = (m, s) => { for (let i = 0; i < s * 20; i++) m.tick(0.05); };

// One recorded battle for all the tests of the file: 75 s, some structure damage, somebody's chat, and an end.
const made = (() => {
  const m = new Match({ seed: 5, soldiers: 3 }), lines = [], live = [];
  m.addObserver((x) => live.push(JSON.parse(JSON.stringify(x))));
  let digest = null;
  recordMatch(m, { line: (t) => lines.push(t), done: (d) => { digest = d; }, meta: { name: 'Test' } });
  run(m, 40);
  const c = m.addClient(() => {});
  m.message(c, { t: 'join', name: 'Ann', race: 'terran', role: 'soldier', team: 0 });
  m.message(c, { t: 'chat', m: 'my secret address' });
  const s = m.teams[1].stronghold;
  for (let i = 0; i < 35; i++) { run(m, 1); m.damageStructure(s, 10, null); m.tick(0.05); }
  m.finish(0);
  return { m, lines, live, digest, text: `${lines.join('\n')}\n` };
})();

test('a recording holds every event and the structure changes of the snapshots it leaves out', () => {
  const r = readReplay(made.text), msgs = r.rows.filter((x) => !x.key).map((x) => JSON.parse(x.line)[2]);
  const events = (list) => list.filter((x) => x.t !== 'snap' && x.t !== 'chat').map((x) => x.t);
  assert.deepEqual(events(msgs), events(made.live), 'all events, in order');
  assert.ok(!made.text.includes('my secret address'), 'what people type is not saved');
  const snaps = msgs.filter((x) => x.t === 'snap'), all = made.live.filter((x) => x.t === 'snap');
  assert.ok(Math.abs(snaps.length - all.length * REPLAY.hz / 20) <= 2);
  const last = (list) => { const st = new Map(); for (const x of list) for (const [id, ...v] of x.st) st.set(id, v); return st; };
  const kept = last(snaps), told = last(all.filter((x) => x.time <= snaps.at(-1).time));
  assert.deepEqual([...kept].sort(), [...told].sort());
  assert.equal(r.rows.filter((x) => x.key).length, 1 + Math.floor((snaps.length) / (REPLAY.keyEvery * REPLAY.hz)));
  assert.equal(r.head.name, 'Test');
  assert.equal(r.digest.winner, 0);
});

test('files that are not replays are refused with a sentence', () => {
  for (const t of ['', 'hello', '{"a":1}', '[1,2]']) assert.throws(() => readReplay(t), /not a Starfall replay/);
  assert.throws(() => readReplay('{"starfall":"replay","format":99}\n'), /another version/);
  assert.throws(() => readReplay('{"starfall":"replay","format":1}\n'), /empty/);
  const cut = made.text.slice(0, Math.floor(made.text.length / 2));
  assert.ok(readReplay(cut).length > 10, 'a file cut short plays as far as it goes');
});

test('between two snapshots: places glide, angles take the short way, far jumps cut, the fallen are not brought back', () => {
  const at = { at: [1, 3, 2], turn: [4] };
  assert.deepEqual(between([[1, 0, 0, 0, 3.1, 7]], [[1, 2, 4, 6, -3.1, 9]], 0.5, at).map((r) => r.map((v) => Math.round(v * 100) / 100)), [[1, 1, 2, 3, 3.14, 7]]);
  assert.deepEqual(between([[1, 0, 0, 0, 0]], [[1, 500, 0, 0, 1]], 0.5, at), [[1, 0, 0, 0, 0]]);
  assert.deepEqual(between([[1, 0, 0, 0, 0]], [], 0.5, at), []);
  const s = { t: 'snap', time: 1, ps: [], st: [], aims: [], sys: { aliens: { a: [[4, 0, 0, 0, 0, 1]] }, fields: { w: 1 } } };
  const b = blendSnaps(s, { ...s, time: 2, sys: {} }, 0.5);
  assert.equal(b.time, 1.5); assert.deepEqual(b.sys, { aliens: { a: [] }, fields: { w: 1 } });
});

test('playback: every event once and in time, smooth snapshots, speeds, pause, and jumps both ways that agree', () => {
  const r = readReplay(made.text), got = []; let clock = 0;
  const p = createPlayback(r, (x) => got.push(x), { ...PLAYBACK, now: () => clock });
  const step = (n) => { for (let i = 0; i < n; i++) { clock += 0.05; p.step(0.05); } };
  p.seek(0);
  assert.equal(got[0].t, 'welcome');
  assert.deepEqual(got[0].spectator, { delay: 0, replay: true });
  step(20 * 80);
  assert.equal(p.ended, true);
  assert.equal(got.at(-1).t, 'end');
  const events = got.filter((x) => x.t !== 'snap' && x.t !== 'welcome').map((x) => x.t);
  assert.deepEqual(events, r.rows.filter((x) => !x.key).map((x) => JSON.parse(x.line)[2]).filter((x) => x.t !== 'snap').map((x) => x.t));
  const snaps = got.filter((x) => x.t === 'snap');
  assert.ok(snaps.length > 20 * 70, 'twenty a second are drawn from five');
  for (let i = 1; i < snaps.length; i++) assert.ok(snaps[i].time >= snaps[i - 1].time - 1e-9 && snaps[i].clock >= snaps[i - 1].clock);
  // structure health arrives in full
  const hp = new Map(); for (const s of snaps) for (const [id, h] of s.st) hp.set(id, h);
  assert.equal(hp.get(made.m.teams[1].stronghold.id), Math.ceil(made.m.teams[1].stronghold.hp));

  got.length = 0; p.seek(5); // after the end: back in the battle
  assert.equal(got[0].t, 'welcome'); assert.equal(p.ended, false);
  p.playing = true; p.speed = 4; const from = p.pos; step(20); assert.ok(Math.abs(p.pos - from - 4) < 0.01);
  p.playing = false; const n = got.length; step(20); assert.equal(got.length, n);
  p.speed = 3; assert.equal(p.speed, 4, 'only the listed speeds');
  for (let i = 0; i < 9; i++) p.notch(1); assert.equal(p.speed, 8);

  // a short jump forward plays through without a new scene and without the fireworks; it ends where a jump from a full state ends
  got.length = 0; p.seek(p.pos + 20);
  assert.ok(!got.some((x) => x.t === 'welcome' || PLAYBACK.momentary.includes(x.t)));
  const a = got.filter((x) => x.t === 'snap').at(-1), t = p.pos;
  const got2 = [], q = createPlayback(r, (x) => got2.push(x), { ...PLAYBACK, now: () => 0 });
  q.seek(t);
  assert.deepEqual(got2.at(-1).ps, a.ps); assert.equal(got2.at(-1).time, a.time);
});

test('the digest and the balance report add up', () => {
  const d = made.digest;
  assert.equal(d.people, 1); assert.equal(d.size, 3); assert.equal(d.winner, 0);
  assert.ok(!JSON.stringify(d).includes('Ann'), 'no names');
  const held = Object.values(d.weapons).reduce((x, w) => x + w.secs, 0);
  assert.ok(held > 60 && held < 75 * 6, `soldier-seconds in hand: ${held}`);
  assert.equal(d.timeline.length, 2);
  const s = summarize([d, { ...d, winner: 1 }, { ...d, winner: null }]);
  assert.deepEqual([s.battles, s.unfinished, s.wins], [2, 1, [1, 1]]);
  for (const x of Object.values(s.race)) assert.ok(x.win === 0.5 && x.picks % 2 === 0);
  const [lo, hi] = interval(1, 2);
  assert.ok(lo < 0.15 && hi > 0.85, 'two games prove nothing');
  const text = report(s, s);
  assert.match(text, /Before: 2 battles/); assert.match(text, /Professions/); assert.match(text, /50% > 50%/);
  assert.doesNotMatch(text, /NaN|undefined|Infinity/);
  assert.doesNotMatch(report(summarize([])), /NaN|undefined|Infinity/);
});

const join = (name) => ({ t: 'join', name, race: 'terran', role: 'soldier' });
const conn = (addr) => ({ addr, account: null, join: null, entry: null, client: null, send() {} });
const answer = (r, url, addr = '1') => new Promise((resolve) => {
  const chunks = [], res = { headersSent: false, on() {}, once() {}, emit() {}, writeHead(code, h) { this.code = code; this.h = h; this.headersSent = true; }, write(c) { chunks.push(c); return true; }, end(c) { if (c) chunks.push(Buffer.from(c)); resolve({ code: this.code, h: this.h, body: Buffer.concat(chunks.map((x) => Buffer.from(x))) }); }, destroy() { resolve({ code: 0 }); }, removeListener() {} };
  if (!r.http({ url, method: 'GET' }, res, addr)) resolve(null);
});

test('the server keeps a battle people played when it is over, and nothing before', async () => {
  const dir = path.join(tmp, 'kept'), r = createReplays({ dir, minSeconds: 5, keep: 2 });
  const l = createLobby({ cfg: loadConfig({}, { soldiers: 2, restartDelay: 0 }), replays: r }), c = conn('10.0.0.1');
  const play = async (people) => {
    if (people) { l.route(c, join('Ann')); } else l.handle(c, { t: 'lobby', op: 'watch' });
    for (let i = 0; i < 20 * 8; i++) l.step();
    assert.equal(r.list().length, before, 'a battle that is still on is not offered');
    l.main.match.finish(0);
    await l.main.recording.finished;
    l.step();
  };
  let before = 0;
  await play(true);
  assert.equal(r.list().length, 1);
  const row = r.list()[0];
  assert.deepEqual([row.people, row.winner, row.size, row.name], [1, 0, 2, 'Public match']);
  const list = JSON.parse((await answer(r, '/api/replays')).body);
  assert.equal(list.replays[0].id, row.id);
  const f = await answer(r, `/api/replays/${row.id}`);
  assert.equal(f.code, 200);
  assert.equal(readReplay(zlib.gunzipSync(f.body).toString()).digest.winner, 0);
  for (const bad of ['..%2f..%2fetc', '../../package', 'x', `${row.id}x`]) assert.equal((await answer(r, `/api/replays/${bad}`)).code, 404);
  assert.equal(await answer(r, '/api/matches'), null);
  let refused = 0; for (let i = 0; i < 20; i++) if ((await answer(r, `/api/replays/${row.id}`)).code === 429) refused++;
  assert.ok(refused > 0, 'downloads are limited per address');

  // a restart of the server finds them again and clears what a crash left behind
  fs.writeFileSync(path.join(dir, '1700000000000-aaaaaaaa.part'), 'x'); fs.writeFileSync(path.join(dir, 'notes.txt'), 'mine');
  const again = createReplays({ dir, keep: 2 });
  assert.equal(again.list()[0].id, row.id);
  assert.ok(!fs.existsSync(path.join(dir, '1700000000000-aaaaaaaa.part')) && fs.existsSync(path.join(dir, 'notes.txt')));
});

test('bots alone, short, unfinished and surplus battles are not kept; keep 0 writes nothing', async () => {
  const dir = path.join(tmp, 'not'), r = createReplays({ dir, minSeconds: 5, keep: 2, now: (() => { let t = 1.7e12; return () => ++t; })() });
  const battle = async (s, person, end = true) => {
    const m = new Match({ seed: 3, soldiers: 1 }), rec = r.record(m);
    if (person) m.message(m.addClient(() => {}), join('Ann'));
    run(m, s); if (end) m.finish(1); else rec.stop();
    await rec.finished;
  };
  await battle(8, false); await battle(1, true); await battle(8, true, false);
  assert.equal(r.list().length, 0);
  for (let i = 0; i < 3; i++) await battle(8, true);
  await new Promise((ok) => setTimeout(ok, 50));
  assert.equal(r.list().length, 2);
  assert.equal(fs.readdirSync(dir).length, 4, 'two pairs and nothing else');
  const off = createReplays({ dir: path.join(tmp, 'off'), keep: 0 });
  assert.equal(off.record(new Match({ seed: 3, soldiers: 1 })), null);
  assert.ok(!fs.existsSync(path.join(tmp, 'off')));
});

test('a folder that cannot be written costs the recording, not the match', async () => {
  const f = path.join(tmp, 'file'); fs.writeFileSync(f, '');
  const errors = [], r = createReplays({ dir: path.join(f, 'x'), log: { error: (w) => errors.push(w) } }), m = new Match({ seed: 3, soldiers: 1 });
  assert.equal(r.record(m), null);
  run(m, 2);
  assert.ok(errors.length > 0);
});
