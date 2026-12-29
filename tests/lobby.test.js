// P5.2: the lobby registry (server/lobby.js): settings validation, create / list / join / leave, caps, seats, garbage
// collection, the tick scheduler, and that two matches in one process share nothing. No sockets: connections are fakes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../server/config.js';
import { createLobby, validateSettings, matchArgs, cleanName, MAIN_ID } from '../server/lobby.js';
import { SETTING_OPTIONS, SETTING_DEFAULTS, LOBBY } from '../server/lobby-data.js';
import { Match } from '../shared/game/match.js';
import { TICK_RATE } from '../shared/constants.js';

const cfgOf = (over = {}) => loadConfig({}, { soldiers: 2, restartDelay: 0, ...over });
const conn = (addr = '10.0.0.1', account = null) => {
  const c = { addr, account, join: null, entry: null, client: null, msgs: [] };
  c.send = (m) => c.msgs.push(m);
  c.last = (k) => [...c.msgs].reverse().find((m) => m.t === 'lobby' && (!k || m.k === k));
  return c;
};
const acct = (n) => ({ id: n, username: `user${n}` });
const create = (lobby, c, settings, name) => lobby.handle(c, { t: 'lobby', op: 'create', name, settings });
const joinMsg = (name, over = {}) => ({ t: 'join', name, race: 'terran', role: 'soldier', ...over });

test('settings: defaults, every value checked, nothing silently changed', () => {
  const d = validateSettings({});
  assert.equal(d.ok, true);
  assert.deepEqual(d.settings, SETTING_DEFAULTS);
  assert.equal(validateSettings(undefined).ok, true);
  const all = validateSettings({ budget: 'unlimited', size: 10, skill: 'elite', fields: 3, pressure: 'high', economy: 'classic', construction: 'auto', combat: 'tab' });
  assert.equal(all.ok, true, 'an old client may still send the retired economy, construction and combat settings');
  assert.equal(all.settings.fields, '3');
  assert.equal('economy' in all.settings || 'construction' in all.settings || 'combat' in all.settings, false, 'they are dropped, not kept');
  for (const bad of [
    { size: 1 }, { size: 11 }, { size: 2.5 }, { size: '5' }, { size: NaN }, { size: null }, { budget: 'rich' }, { budget: 8 }, { skill: 'god' },
    { fields: 4 }, { fields: 'auto' }, { pressure: 'extreme' }, { budget: '__proto__' }, { budget: 'constructor' },
    { surprise: 1 }, { sandbox: true }, 'x', [], 5,
  ]) assert.equal(validateSettings(bad).ok, false, JSON.stringify(bad));
  assert.equal(validateSettings({ size: 99 }).field, 'size');
  assert.equal(validateSettings({ nope: 1 }).field, 'nope');
});

test('names are capped and cleaned', () => {
  assert.equal(cleanName('  Hello\n\tworld  '), 'Hello world');
  assert.equal(cleanName('x'.repeat(100)).length, 24);
  assert.equal(cleanName('a\u0000b​c‮d'), 'a b c d');
  assert.equal(cleanName({ toString: () => 'x' }), '');
  assert.equal(cleanName(12), '');
});

test('settings flow into the Match', () => {
  const lobby = createLobby({ cfg: cfgOf() });
  const c = conn();
  create(lobby, c, { budget: 'veteran', size: 3, skill: 'elite', fields: 3, pressure: 'high', economy: 'classic', construction: 'auto' });
  const m = c.entry.match;
  assert.equal(m.soldiers, 3);
  assert.equal(m.skill, SETTING_OPTIONS.skill.elite);
  assert.equal(m.settings.gearBudget, 24);
  assert.equal(m.settings.pressure, 'high');
  assert.equal('economy' in m.settings || 'construction' in m.settings, false);
  assert.equal(m.map.fields.length, 3);
  assert.equal([...m.players.values()].filter((p) => p.team === 0).length, 3, 'a team of 3 bots');
  const u = createLobby({ cfg: cfgOf() });
  const c2 = conn();
  create(u, c2, { budget: 'unlimited', fields: 5 });
  assert.equal(c2.entry.match.settings.gearBudget, Infinity);
  assert.equal(c2.entry.match.map.fields.length, 5);
  assert.deepEqual(matchArgs(SETTING_DEFAULTS).settings.gearBudget, 8);
});

test('the default public match keeps the old one-click flow', () => {
  const cfg = cfgOf();
  const lobby = createLobby({ cfg });
  assert.equal(lobby.size, 0);
  const a = conn(), b = conn('10.0.0.2');
  assert.equal(lobby.route(a, joinMsg('Ann')), true);
  assert.equal(lobby.route(b, joinMsg('Bob')), true);
  assert.equal(a.entry.id, MAIN_ID);
  assert.equal(a.entry, b.entry);
  assert.equal(a.msgs.some((m) => m.t === 'lobby'), false, 'the legacy path sends no lobby message');
  assert.ok(a.msgs.some((m) => m.t === 'welcome'));
  assert.equal(a.entry.match.settings.gearBudget, 0, 'the old default (fresh) and the configured economy');
  assert.equal(a.entry.match.seed, cfg.seed >>> 0);
  assert.equal(a.entry.match.soldiers, 2);
  assert.equal(a.entry.match.skill, cfg.skill);
  assert.equal(lobby.size, 1);
  assert.equal(lobby.list()[0].players, 2);
  // a message before any join does nothing but ping
  const idle = conn('10.0.0.3');
  assert.equal(lobby.route(idle, { t: 'chat', m: 'hi' }), false);
  lobby.route(idle, { t: 'ping', c: 7 });
  assert.deepEqual(idle.msgs, [{ t: 'pong', c: 7 }]);
});

test('create, list, join, leave', () => {
  const lobby = createLobby({ cfg: cfgOf({ maxMatches: 4, lobbyBurst: 100 }) });
  const host = conn('10.0.0.1', acct(1)), guest = conn('10.0.0.2');
  const r = create(lobby, host, { size: 3 }, '  My <b>game</b>  ');
  assert.equal(r.ok, true);
  const joined = host.last('joined');
  assert.equal(joined.name, 'My <b>game</b>', 'text is data: the client must not render it as HTML');
  assert.equal(joined.settings.size, 3);
  assert.equal(joined.seats, 6);
  const id = joined.id;
  assert.match(id, /^[a-z0-9]{1,12}$/);

  guest.msgs.length = 0;
  lobby.handle(guest, { t: 'lobby', op: 'list' });
  const list = guest.last('list');
  assert.equal(list.matches.length, 1);
  const row = list.matches[0];
  assert.deepEqual(Object.keys(row).sort(), ['age', 'connected', 'id', 'main', 'name', 'players', 'seats', 'settings', 'state', 'time', 'watching']);
  const dump = JSON.stringify(list);
  assert.ok(!dump.includes('10.0.0.1') && !dump.includes('user1'), 'no address or account in a listing');
  assert.equal(row.state, 'playing');

  assert.equal(lobby.handle(guest, { t: 'lobby', op: 'join', id: 'nosuch' }).code, 'unknown');
  assert.equal(lobby.handle(guest, { t: 'lobby', op: 'join', id: '../etc' }).code, 'unknown');
  assert.equal(lobby.handle(guest, { t: 'lobby', op: 'join', id: { a: 1 } }).code, 'unknown');
  assert.equal(guest.last('err').code, 'unknown');
  assert.equal(lobby.handle(guest, { t: 'lobby', op: 'join', id: id.toUpperCase() }).ok, true);
  assert.equal(guest.entry, host.entry);
  assert.equal(lobby.handle(guest, { t: 'lobby', op: 'join', id }).code, 'busyself');
  assert.equal(lobby.handle(guest, { t: 'lobby', op: 'wat' }).code, 'bad');

  lobby.route(guest, joinMsg('Gus'));
  assert.equal(lobby.list().find((x) => x.id === id).players, 1);
  lobby.handle(guest, { t: 'lobby', op: 'leave' });
  assert.equal(guest.entry, null);
  assert.equal(guest.last().k, 'left');
  assert.equal(lobby.list().find((x) => x.id === id).players, 0, 'the seat is free again');
  assert.equal(lobby.handle(guest, { t: 'lobby', op: 'leave' }).ok, true, 'leaving twice is harmless');
});

test('caps: max matches (busy), per address, guests, creation rate, lobby message rate', () => {
  const lobby = createLobby({ cfg: cfgOf({ maxMatches: 3, perAddressMatches: 1 }) });
  lobby.route(conn('9.9.9.9'), joinMsg('x')); // the default match takes a slot
  const a = conn('1.1.1.1'), b = conn('2.2.2.2'), c = conn('3.3.3.3');
  assert.equal(create(lobby, a).ok, true);
  const again = conn('1.1.1.1');
  assert.equal(create(lobby, again).code, 'limit', 'one live match per address');
  assert.equal(create(lobby, b).ok, true);
  assert.equal(lobby.size, 3);
  const r = create(lobby, c);
  assert.equal(r.code, 'busy');
  assert.match(c.last('err').m, /as many matches/);
  const viaAccount = conn('4.4.4.4', acct(7));
  lobby.leave(a); lobby.closeAll('x');
  // limits by account follow the account across addresses
  const l2 = createLobby({ cfg: cfgOf({ maxMatches: 5 }) });
  assert.equal(create(l2, conn('5.5.5.5', acct(7))).ok, true);
  assert.equal(create(l2, conn('6.6.6.6', acct(7))).code, 'limit');
  void viaAccount;

  const noGuests = createLobby({ cfg: cfgOf({ guestCreate: false }) });
  assert.equal(create(noGuests, conn()).code, 'guest');
  assert.equal(create(noGuests, conn('1.2.3.4', acct(1))).ok, true);

  const l3 = createLobby({ cfg: cfgOf({ maxMatches: 16, perAddressMatches: 16, createBurst: 2, createPerMin: 1 }) });
  const codes = [];
  for (let i = 0; i < 4; i++) codes.push(create(l3, conn('7.7.7.7')).ok ? 'ok' : 'no');
  assert.deepEqual(codes, ['ok', 'ok', 'no', 'no'], 'creation attempts are rate limited per address');

  const spam = conn();
  let refused = 0;
  for (let i = 0; i < 30; i++) if (lobby.handle(spam, { t: 'lobby', op: 'list' }).code === 'rate') refused++;
  assert.ok(refused >= 30 - LOBBY.messageBurst - 1, `lobby messages are rate limited (${refused} refused)`);
});

test('invalid create requests are refused with the field, and create nothing', () => {
  const lobby = createLobby({ cfg: cfgOf() });
  const c = conn();
  const r = create(lobby, c, { size: 50 });
  assert.equal(r.code, 'invalid');
  assert.equal(c.last('err').field, 'size');
  assert.equal(create(lobby, c, { budget: 'x' }).code, 'invalid');
  assert.equal(lobby.handle(c, { t: 'lobby', op: 'create', name: { x: 1 } }).code, 'invalid');
  assert.equal(lobby.size, 0);
  assert.equal(c.entry, null);
});

test('seats: a full team sends you to the other, both full refuses; commanders are extra', () => {
  const lobby = createLobby({ cfg: cfgOf() });
  const host = conn('1.1.1.1');
  create(lobby, host, { size: 2 });
  const e = host.entry;
  const people = [];
  for (let i = 0; i < 4; i++) { const p = conn(`2.2.2.${i}`); lobby.handle(p, { t: 'lobby', op: 'join', id: e.id }); assert.equal(lobby.route(p, joinMsg(`P${i}`, { team: 0 })), true); people.push(p); }
  const humans = [...e.match.players.values()].filter((p) => !p.bot);
  assert.equal(humans.filter((p) => p.team === 0).length, 2);
  assert.equal(humans.filter((p) => p.team === 1).length, 2, 'team 0 was full: the rest went to team 1');
  const extra = conn('3.3.3.3');
  lobby.handle(extra, { t: 'lobby', op: 'join', id: e.id });
  assert.equal(lobby.route(extra, joinMsg('Late', { team: 0 })), false);
  assert.equal(extra.last('err').code, 'full');
  assert.equal(extra.entry, null, 'a refused join does not hold a seat');
  const cmd = conn('4.4.4.4');
  lobby.handle(cmd, { t: 'lobby', op: 'join', id: e.id });
  assert.equal(lobby.route(cmd, joinMsg('Boss', { team: 0, role: 'commander' })), true);
  assert.equal(e.match.teams[0].commander !== null, true);
  assert.equal(host.entry, e);
  assert.equal(lobby.humans(e), 5);
});

test('garbage collection: empty matches close after the grace, finished ones after the end screen, the default restarts', () => {
  const lobby = createLobby({ cfg: cfgOf({ emptyCloseSeconds: 60, endedCloseSeconds: 30, restartDelay: 20 }) });
  const a = conn('1.1.1.1'), b = conn('2.2.2.2');
  create(lobby, a); create(lobby, b);
  const ea = a.entry, eb = b.entry;
  lobby.route(conn('9.9.9.9'), joinMsg('main'));
  const now = Date.now();
  lobby.drop(a);
  assert.equal(lobby.get(ea.id).conns.size, 0);
  lobby.sweep(now + 59_000);
  assert.ok(lobby.get(ea.id), 'still held during the rejoin grace');
  // somebody rejoins in time: the clock restarts
  const back = conn('1.1.1.1');
  assert.equal(lobby.handle(back, { t: 'lobby', op: 'join', id: ea.id }).ok, true);
  lobby.sweep(now + 200_000);
  assert.ok(lobby.get(ea.id), 'in use');
  lobby.drop(back);
  lobby.sweep(Date.now() + 61_000);
  assert.equal(lobby.get(ea.id), null, 'empty for 60 s: closed');
  assert.ok(lobby.get(eb.id));
  assert.ok(lobby.get(MAIN_ID), 'the default match is never closed for being empty');

  // finished: players are told, then it closes
  eb.match.finish(1);
  lobby.step(); // reports the end
  assert.ok(eb.endedAt);
  lobby.sweep(eb.endedAt + 29_000);
  assert.ok(lobby.get(eb.id));
  lobby.sweep(eb.endedAt + 31_000);
  assert.equal(lobby.get(eb.id), null);
  assert.equal(b.entry, null);
  assert.deepEqual([b.last().k, b.last().why], ['left', 'ended']);
  // the default match restarts with its people re-joined
  const m = lobby.main, seed0 = m.match.seed;
  const person = [...m.conns][0];
  m.match.finish(0);
  lobby.step();
  lobby.sweep(m.endedAt + 21_000);
  assert.notEqual(lobby.main.match.seed, seed0);
  assert.equal(lobby.humans(lobby.main), 1);
  assert.equal(person.entry, lobby.main);
});

test('no cross-match delivery: chat and broadcasts stay in the match', () => {
  const lobby = createLobby({ cfg: cfgOf() });
  const a = conn('1.1.1.1'), b = conn('2.2.2.2');
  create(lobby, a); create(lobby, b);
  lobby.route(a, joinMsg('Ann')); lobby.route(b, joinMsg('Bob'));
  a.msgs.length = 0; b.msgs.length = 0;
  lobby.route(a, { t: 'chat', m: 'secret' });
  assert.ok(a.msgs.some((m) => m.t === 'chat' && m.m === 'secret'));
  assert.equal(b.msgs.some((m) => m.t === 'chat'), false);
  for (let i = 0; i < 5; i++) lobby.step();
  const ids = (c) => new Set(c.msgs.filter((m) => m.t === 'snap').flatMap((m) => (m.ps || []).map((p) => p[0] ?? p.id)));
  assert.ok(a.msgs.some((m) => m.t === 'snap') && b.msgs.some((m) => m.t === 'snap'));
  assert.notEqual(a.entry.match, b.entry.match);
  assert.notEqual(a.entry.match.seed, b.entry.match.seed);
  void ids;
});

// ---------------------------------------------------------------- isolation and scheduling

/** A compact fingerprint of a match: enough to notice any divergence over a few hundred ticks. */
function fingerprint(m) {
  const ps = [...m.players.values()].map((p) => [p.id, p.team, p.alive, Math.round(p.pos.x * 100), Math.round(p.pos.z * 100), Math.round(p.hp)].join(':'));
  return JSON.stringify({ t: Math.round(m.time * 100), ps, flux: m.teams.map((t) => Math.round(t.flux)), kills: m.teams.map((t) => t.kills), st: m.structures.size });
}
const run = (m, ticks) => { for (let i = 0; i < ticks; i++) m.tick(1 / TICK_RATE); };

test('two AI-only matches in one process share no state: interleaved runs equal solo runs', () => {
  const mk = (seed, extra = {}) => new Match({ seed, soldiers: 3, skill: 0.5, settings: { fields: 3, ...extra } });
  const TICKS = 300;
  const soloA = mk(11); run(soloA, TICKS);
  const soloB = mk(222, { pressure: 'high', gearBudget: 24 }); run(soloB, TICKS);
  const a = mk(11), b = mk(222, { pressure: 'high', gearBudget: 24 });
  for (let i = 0; i < TICKS; i++) { a.tick(1 / TICK_RATE); b.tick(1 / TICK_RATE); }
  assert.equal(fingerprint(a), fingerprint(soloA), 'match A is unaffected by B running beside it');
  assert.equal(fingerprint(b), fingerprint(soloB), 'match B is unaffected by A running beside it');
  assert.notEqual(fingerprint(a), fingerprint(b), 'different seeds, different games');
  assert.notEqual(a.map.fields.length === 0, true);
  // nothing mutable is shared between the two objects
  for (const k of ['players', 'structures', 'projectiles', 'entities', 'clients', 'teams', 'nav', 'terrain', 'colliders', 'map', 'settings', 'rnd']) assert.notEqual(a[k], b[k], k);
  assert.notEqual(a.teams[0].ai, b.teams[0].ai);
  assert.notEqual(a.teams[0].cooldowns, b.teams[0].cooldowns);
  for (const s of a.systems) assert.ok(!b.systems.includes(s));
  // every system's own api object (match.loot, match.fields ...) is its own
  for (const k of Object.keys(a)) {
    const x = a[k], y = b[k];
    if (x && y && typeof x === 'object' && !(x instanceof Function) && x === y) assert.fail(`match.${k} is shared`);
  }
});

test('scheduler: every match gets its turn under a tight budget, nobody starves', () => {
  let clock = 0;
  const lobby = createLobby({ cfg: cfgOf({ maxMatches: 8, perAddressMatches: 8, createBurst: 20, tickBudgetMs: 40 }), now: () => clock });
  const cs = [];
  for (let i = 0; i < 4; i++) {
    const c = conn(`8.8.8.${i}`);
    create(lobby, c, { size: 2 });
    c.entry.match.tick = () => { clock += 30; }; // every tick costs 30 ms of fake time
    cs.push(c);
  }
  const counts = new Map(cs.map((c) => [c.entry.id, 0]));
  for (const c of cs) { const t = c.entry.match.tick; c.entry.match.tick = (dt) => { counts.set(c.entry.id, counts.get(c.entry.id) + 1); t(dt); }; }
  const PASSES = 80;
  for (let i = 0; i < PASSES; i++) lobby.step();
  const n = [...counts.values()];
  assert.ok(Math.min(...n) > 0, 'no match starved');
  assert.ok(Math.max(...n) - Math.min(...n) <= 2, `fair share: ${n.join(', ')}`);
  assert.ok(Math.max(...n) < PASSES, 'a crowded server slows every match rather than running over budget');
  assert.ok(lobby.stats.skipped > 0);
  // a roomy budget ticks every match every pass
  clock = 0;
  const roomy = createLobby({ cfg: cfgOf({ maxMatches: 8, perAddressMatches: 8, tickBudgetMs: 200 }), now: () => clock });
  const rc = [];
  for (let i = 0; i < 3; i++) { const c = conn(`7.7.7.${i}`); create(roomy, c, { size: 2 }); let k = 0; c.entry.match.tick = () => { k++; clock += 10; }; c.k = () => k; rc.push(c); }
  for (let i = 0; i < 10; i++) roomy.step();
  assert.deepEqual(rc.map((c) => c.k()), [10, 10, 10]);
});

test('tick time with several AI-only matches in one process (reported, loosely bounded)', () => {
  const lobby = createLobby({ cfg: cfgOf({ maxMatches: 8, perAddressMatches: 8, createBurst: 20, soldiers: 5, tickBudgetMs: 1e6 }) });
  const cs = [];
  for (let i = 0; i < 4; i++) { const c = conn(`6.6.6.${i}`); create(lobby, c, { size: 5 }); cs.push(c); }
  for (let i = 0; i < 40; i++) lobby.step(); // warm up
  const base = { passes: lobby.stats.passes, ms: lobby.stats.passMs };
  const PASSES = 200;
  for (let i = 0; i < PASSES; i++) lobby.step();
  const avg = (lobby.stats.passMs - base.ms) / (lobby.stats.passes - base.passes);
  console.log(`# 4 matches of 5v5 AI: ${avg.toFixed(2)} ms per scheduler pass (${(avg / 4).toFixed(2)} ms per match tick, budget ${1000 / TICK_RATE} ms)`);
  assert.ok(avg < 1000 / TICK_RATE * 2, `4 matches fit in two tick periods (got ${avg.toFixed(1)} ms)`);
  assert.equal(lobby.stats.skipped, 0);
});

// ---------------------------------------------------------------- over real sockets

import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import WebSocket from 'ws';
import { createApp } from '../server/app.js';
import { createLogger } from '../server/log.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-lobby-'));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function boot(over = {}) {
  const cfg = loadConfig({}, { port: 0, soldiers: 2, feedbackDir: path.join(tmp, 'fb'), perAddressConnections: 100, connectBurst: 500, perAddressMatches: 5, ...over });
  const app = await createApp(cfg, { prod: true, staticDir: path.join(tmp, 'none'), log: createLogger({ write: () => {} }), quiet: true });
  const port = await app.start();
  return { app, url: `ws://127.0.0.1:${port}/ws`, http: `http://127.0.0.1:${port}` };
}
function sock(url) {
  const ws = new WebSocket(url);
  const c = { ws, msgs: [], send: (m) => ws.send(JSON.stringify(m)) };
  ws.on('message', (d) => c.msgs.push(JSON.parse(d)));
  ws.on('error', () => {});
  c.opened = new Promise((r) => ws.on('open', r));
  c.next = (pred, ms = 4000) => new Promise((resolve, reject) => {
    const end = Date.now() + ms;
    const look = () => {
      const m = c.msgs.find(pred);
      if (m) return resolve(m);
      if (Date.now() > end) return reject(new Error(`not seen; got ${c.msgs.map((x) => x.t + (x.k ? '/' + x.k : '')).join(',')}`));
      setTimeout(look, 15);
    };
    look();
  });
  return c;
}
const kind = (t, k) => (m) => m.t === t && (k === undefined || m.k === k);

test('over sockets: create, list over HTTP, join, play in separate matches, one-click flow untouched', async () => {
  const s = await boot();
  const a = sock(s.url), b = sock(s.url), q = sock(s.url);
  try {
    await Promise.all([a.opened, b.opened, q.opened]);
    q.send(joinMsg('Quick')); // no lobby message: the default public match
    await q.next(kind('welcome'));
    a.send({ t: 'lobby', op: 'create', name: 'Night shift', settings: { size: 3, budget: 'veteran', fields: 3 } });
    const made = await a.next(kind('lobby', 'joined'));
    assert.equal(made.settings.size, 3);
    a.send(joinMsg('Ann'));
    await a.next(kind('welcome'));

    const r = await fetch(`${s.http}/api/matches`);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('cache-control'), 'no-store');
    const j = await r.json();
    assert.equal(j.matches.length, 2);
    assert.equal(j.matches[0].main, true);
    assert.equal(j.matches[1].name, 'Night shift');
    assert.ok(!JSON.stringify(j).includes('127.0.0.1'));
    assert.equal((await fetch(`${s.http}/api/matches`, { method: 'POST' })).status, 405);
    assert.equal((await (await fetch(`${s.http}/healthz`)).json()).matches, 2);

    b.send({ t: 'lobby', op: 'list' });
    const listed = await b.next(kind('lobby', 'list'));
    assert.equal(listed.matches.length, 2);
    b.send({ t: 'lobby', op: 'join', id: made.id });
    await b.next(kind('lobby', 'joined'));
    b.send(joinMsg('Bea'));
    await b.next(kind('welcome'));
    a.send({ t: 'chat', m: 'hello team', team: 0 });
    await b.next((m) => m.t === 'chat' && m.m === 'hello team');
    assert.equal(q.msgs.some((m) => m.t === 'chat' && m.m === 'hello team'), false, 'the other match never hears it');
    assert.equal(s.app.match.players.size > 0 && [...s.app.match.players.values()].filter((p) => !p.bot).length, 1, 'default match holds only Quick');

    b.send({ t: 'lobby', op: 'leave' });
    await b.next(kind('lobby', 'left'));
    b.send({ t: 'lobby', op: 'join', id: 'zzzzzz' });
    assert.equal((await b.next(kind('lobby', 'err'))).code, 'unknown');
  } finally {
    for (const c of [a, b, q]) c.ws.close();
    await s.app.stop();
  }
});

test('over sockets: a full server says busy', async () => {
  const s = await boot({ maxMatches: 2 });
  const a = sock(s.url);
  try {
    await a.opened;
    a.send({ t: 'lobby', op: 'create' });
    await a.next(kind('lobby', 'joined')); // the default match is created at start: this is the second
    const b = sock(s.url); await b.opened;
    b.send({ t: 'lobby', op: 'create' });
    const e = await b.next(kind('lobby', 'err'));
    assert.equal(e.code, 'busy');
    assert.match(e.m, /as many matches/);
    b.ws.close();
  } finally { a.ws.close(); await s.app.stop(); }
});

test('the public match takes the maps in turn, or keeps the one it is told to', () => {
  const play = (over) => {
    const lobby = createLobby({ cfg: loadConfig({}, { soldiers: 2, restartDelay: 0, ...over }) });
    const got = [];
    const main = lobby.ensureMain();
    for (let i = 0; i < 3; i++) {
      got.push([main.settings.map, main.match.mapOpts.layout]);
      lobby.restartMain(main);
    }
    return got;
  };
  assert.deepEqual(play({}), [['passes', 'passes'], ['braid', 'braid'], ['passes', 'passes']]);
  assert.deepEqual(play({ firstMap: 'braid' }).map(([m]) => m), ['braid', 'passes', 'braid']);
  assert.deepEqual(play({ onlineMap: 'braid' }).map(([, m]) => m), ['braid', 'braid', 'braid']);
  assert.equal(loadConfig({ ONLINE_MAP: 'nonsense' }).onlineMap, 'alternate');
});
