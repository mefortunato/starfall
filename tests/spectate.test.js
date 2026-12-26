// Spectators (DESIGN §17.23): the match's teamless observer, the delayed stream (server/spectate.js), and the seat lock that
// keeps people who watched a battle out of it. No sockets: connections are fakes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../server/config.js';
import { createLobby, MAIN_ID } from '../server/lobby.js';
import { Match } from '../shared/game/match.js';
import { TICK_RATE } from '../shared/constants.js';

const DELAY = 3;
const lobbyOf = (over = {}) => createLobby({ cfg: loadConfig({}, { soldiers: 2, restartDelay: 0, lobbyBurst: 1000, spectateDelay: DELAY, ...over }) });
const conn = (addr, account = null) => {
  const c = { addr, account, join: null, entry: null, client: null, msgs: [] };
  c.send = (m) => c.msgs.push(m);
  c.lobby = (k) => c.msgs.filter((m) => m.t === 'lobby' && m.k === k);
  c.of = (t) => c.msgs.filter((m) => m.t === t);
  return c;
};
const acct = (n) => ({ id: n, username: `user${n}` });
const joinMsg = (name, over = {}) => ({ t: 'join', name, race: 'terran', role: 'soldier', ...over });
const watch = (l, c, id) => l.handle(c, { t: 'lobby', op: 'watch', ...(id ? { id } : {}) });
const leave = (l, c) => l.handle(c, { t: 'lobby', op: 'leave' });
const steps = (l, seconds) => { for (let i = 0; i < seconds * TICK_RATE; i++) l.step(); };

test('an observer sees both teams and changes nothing', () => {
  const run = (observed) => {
    const m = new Match({ seed: 5, soldiers: 3 }), got = [];
    if (observed) { const o = m.addObserver((x) => got.push(JSON.stringify(x))); m.observerWelcome(o); }
    for (let i = 0; i < 40 * TICK_RATE; i++) { m.tick(1 / TICK_RATE); if (observed && i % 100 === 0) JSON.stringify(m.observerWelcome([...m.clients][0])); }
    return { got: got.map((x) => JSON.parse(x)), state: JSON.stringify([...m.players.values()].map((p) => [p.id, p.team, p.pos, p.hp, p.kills, p.credits])) , m };
  };
  const a = run(true), b = run(false);
  assert.equal(a.state, b.state, 'the simulation is the same with and without an observer');
  assert.equal(a.m.players.size, 6, 'an observer takes no seat');
  const snaps = a.got.filter((x) => x.t === 'snap'), last = snaps.at(-1);
  assert.equal(snaps.length, 40 * TICK_RATE);
  const teams = new Set(last.ps.map((r) => a.m.players.get(r[0]).team));
  assert.deepEqual([...teams].sort(), [0, 1], 'no fog of war');
  assert.equal(last.ps.length, [...a.m.players.values()].filter((p) => p.alive).length);
  assert.equal(last.flux.length, 2);
  assert.equal(last.me, null);
  assert.ok(last.sys.workers.w.length && last.sys.workers.e.length, 'the haulers of both teams');
});

test('team chat and team notes never reach an observer, public chat does', () => {
  const m = new Match({ seed: 5, soldiers: 2 }), got = [];
  m.addObserver((x) => got.push(x));
  const c = m.addClient(() => {});
  m.message(c, joinMsg('Ann', { team: 0 }));
  got.length = 0;
  m.message(c, { t: 'chat', m: 'secret plan', team: true });
  m.toTeam(0, { t: 'note', m: 'secret note' });
  m.toTeam(1, { t: 'note', m: 'secret note' });
  m.message(c, { t: 'chat', m: 'hello all', team: false });
  assert.deepEqual(got.map((x) => x.m), ['hello all']);
  const o = [...m.clients].find((x) => x.observer);
  for (const t of ['join', 'chat', 'build', 'order', 'role', 'loadout', 's']) m.message(o, { t, m: 'x', role: 'commander', p: [0, 0, 0] });
  assert.equal(m.players.size, 4, 'an observer cannot act or join');
});

test('a battle with only bots is live and leaves no lock', () => {
  const l = lobbyOf(), w = conn('10.0.0.1');
  assert.equal(watch(l, w).ok, true);
  assert.equal(w.lobby('watching')[0].delay, 0);
  assert.equal(w.of('welcome').length, 1, 'the picture is there at once');
  assert.deepEqual(w.of('welcome')[0].spectator, { delay: 0 });
  assert.equal('you' in w.of('welcome')[0] && w.of('welcome')[0].you, 0);
  steps(l, 1);
  assert.equal(w.of('snap').length, TICK_RATE, 'watching alone keeps the bots fighting');
  assert.ok(Math.abs(w.of('snap').at(-1).time - l.main.match.time) < 0.01);
  assert.equal(l.list()[0].watching, 1);
  assert.equal(l.list()[0].players, 0);
  leave(l, w);
  assert.equal(l.route(w, joinMsg('Will')), true, 'nobody was there to be spied on');
});

test('with people in it the stream runs behind, and stands still until the delay has built up', () => {
  const l = lobbyOf(), w = conn('10.0.0.1'), p = conn('10.0.0.2');
  watch(l, w);
  steps(l, 2);
  l.route(p, joinMsg('Ann'));
  assert.equal(w.lobby('hold')[0].s, DELAY);
  const n = w.of('snap').length;
  steps(l, DELAY - 0.1);
  assert.equal(w.of('snap').length, n, 'nothing newer than the delay allows');
  assert.equal(w.msgs.some((m) => m.t === 'pj' && m.p.name === 'Ann'), false);
  steps(l, 4);
  assert.ok(w.of('snap').length > n);
  assert.ok(Math.abs(l.main.match.time - w.of('snap').at(-1).time - DELAY) < 0.11, 'exactly the delay behind');
  const times = w.of('snap').map((s) => s.time);
  assert.ok(times.every((t, i) => !i || t > times[i - 1]), 'no gap, no repeat');
  assert.equal(w.of('welcome').length, 1, 'the later full states are for newcomers only');

  const late = conn('10.0.0.3');
  assert.equal(watch(l, late).ok, true);
  assert.equal(late.lobby('watching')[0].delay, DELAY);
  assert.equal(late.of('welcome').length, 1, 'a newcomer starts at once: the past is on the tape');
  assert.ok(l.main.match.time - late.of('snap').concat(late.of('welcome')).at(-1).time >= DELAY - 0.01);
});

test('a young battle makes spectators wait, and never shows anything early', () => {
  const l = lobbyOf(), p = conn('10.0.0.2'), w = conn('10.0.0.1');
  l.route(p, joinMsg('Ann'));
  watch(l, w);
  assert.equal(w.of('welcome').length, 0);
  assert.equal(w.lobby('wait')[0].s, DELAY);
  steps(l, DELAY - 0.1);
  assert.equal(w.of('welcome').length + w.of('snap').length, 0);
  leave(l, w);
  assert.equal(l.route(w, joinMsg('Will')), true, 'they saw nothing, so they may still play');
  const w2 = conn('10.0.0.3');
  watch(l, w2);
  steps(l, 0.5);
  assert.equal(w2.of('welcome').length, 1);
});

test('who has watched a battle cannot take a seat in it: address, account, any window', () => {
  const l = lobbyOf(), p = conn('10.0.0.2');
  l.route(p, joinMsg('Ann'));
  steps(l, DELAY + 1);
  const w = conn('10.0.0.1', acct(7));
  watch(l, w);
  assert.equal(w.of('welcome').length, 1);
  assert.equal(l.route(w, joinMsg('Will')), false, 'a spectator cannot just send a join');
  leave(l, w);
  assert.equal(l.route(w, joinMsg('Will')), false);
  assert.equal(w.lobby('err').at(-1).code, 'watched');
  assert.equal(l.handle(w, { t: 'lobby', op: 'join', id: MAIN_ID }).code, 'watched');
  const reload = conn('10.0.0.1');
  assert.equal(l.route(reload, joinMsg('Will')), false, 'a reload as a guest');
  const phone = conn('10.9.9.9', acct(7));
  assert.equal(l.route(phone, joinMsg('Will')), false, 'the same account from elsewhere');
  const early = conn('10.0.0.8');           // came in before watching in another window
  l.handle(early, { t: 'lobby', op: 'join', id: MAIN_ID });
  const early2 = conn('10.0.0.8');
  watch(l, early2);
  assert.equal(early2.of('welcome').length, 1);
  assert.equal(l.route(early, joinMsg('Eve')), false);
  assert.equal(l.route(conn('10.0.0.5', acct(8)), joinMsg('Bob')), true, 'others may join');
  assert.equal(l.main.match.players.size, 4);
  // another match is not affected
  const other = conn('10.0.0.1', acct(7));
  assert.equal(l.handle(other, { t: 'lobby', op: 'create', settings: { size: 2 } }).ok, true);
  assert.equal(l.route(other, joinMsg('Will')), true);
});

test('who plays in a battle cannot watch it beside', () => {
  const l = lobbyOf(), p = conn('10.0.0.2', acct(3));
  l.route(p, joinMsg('Ann'));
  steps(l, DELAY + 1);
  assert.equal(watch(l, conn('10.0.0.2')).code, 'playing');
  assert.equal(watch(l, conn('10.9.9.9', acct(3))).code, 'playing');
  // ...nor by starting to watch before taking the seat
  const l2 = lobbyOf(), other = conn('10.0.0.9'), a = conn('10.0.0.2'), b = conn('10.0.0.2');
  l2.route(other, joinMsg('Bob'));
  watch(l2, a);
  l2.route(b, joinMsg('Ann'));
  steps(l2, DELAY + 1);
  assert.equal(a.of('welcome').length, 0);
  assert.equal(a.lobby('err').at(-1).code, 'playing');
  assert.equal(a.entry, null);
});

test('the address lock can be turned off for people who share one', () => {
  const l = lobbyOf({ spectateAddressLock: false }), p = conn('10.0.0.2', acct(3));
  l.route(p, joinMsg('Ann'));
  steps(l, DELAY + 1);
  const w = conn('10.0.0.2');
  assert.equal(watch(l, w).ok, true);
  leave(l, w);
  assert.equal(l.route(w, joinMsg('Will')), true);
  assert.equal(watch(l, conn('10.9.9.9', acct(3))).code, 'playing', 'accounts are always recognised');
});

test('the next battle follows the old one on the tape, and is free to join until it is seen', () => {
  const l = lobbyOf(), p = conn('10.0.0.2'), w = conn('10.0.0.1');
  l.route(p, joinMsg('Ann'));
  steps(l, DELAY + 1);
  watch(l, w);
  const first = l.main.match;
  first.finish(0);
  steps(l, 0.5);                                   // restartDelay 0: the next match is on
  assert.notEqual(l.main.match, first);
  assert.equal(w.of('end').length, 0, 'the end is as late as everything else');
  const w2 = conn('10.0.0.1');
  assert.equal(l.route(w2, joinMsg('Will')), true, 'the lock went with the old battle');
  l.drop(w2);
  steps(l, DELAY + 0.5);
  assert.equal(w.of('end').length, 1);
  assert.equal(w.of('welcome').length, 2, 'then the new battle begins on the stream');
  assert.equal(w.of('welcome')[1].seed, l.main.match.seed);
  assert.equal(l.route(conn('10.0.0.1'), joinMsg('Will')), false, 'and now it is locked too');
});

test('a finished created match stays until its spectators have seen the end', async () => {
  const l = lobbyOf({ endedCloseSeconds: 0 }), host = conn('10.0.0.2'), w = conn('10.0.0.1');
  l.handle(host, { t: 'lobby', op: 'create', settings: { size: 2 } });
  l.route(host, joinMsg('Ann'));
  steps(l, DELAY + 1);
  watch(l, w, host.entry.id);
  const e = host.entry;
  e.match.finish(1);
  steps(l, 0.2);
  l.sweep(Date.now() + 1000);
  assert.equal(e.closed, false);
  l.sweep(Date.now() + (DELAY + 1) * 1000);
  assert.equal(e.closed, true);
  assert.equal(w.lobby('left').at(-1).why, 'ended');
  assert.equal(w.entry, null);
});

test('limits: how many, off, unknown matches; the tape does not grow', () => {
  const l = lobbyOf({ maxSpectators: 1 }), w = conn('10.0.0.1');
  assert.equal(watch(l, w, 'nosuch').code, 'unknown');
  assert.equal(watch(l, w).ok, true);
  assert.equal(watch(l, w).code, 'busyself');
  assert.equal(watch(l, conn('10.0.0.3')).code, 'crowded');
  assert.equal(watch(lobbyOf({ maxSpectators: 0 }), conn('10.0.0.3')).code, 'nowatch');
  const off = lobbyOf({ maxSpectators: 0 }), p = conn('10.0.0.4');
  off.route(p, joinMsg('P'));
  steps(off, 5);
  assert.ok(p.of('snap').length > 0);
  assert.ok(![...p.entry.match.clients].some((c) => c.observer), 'nothing is recorded when watching is off');
  l.route(conn('10.0.0.2'), joinMsg('Ann'));
  steps(l, DELAY + 4);
  const n = l.main.spectators.length;
  steps(l, 20);
  assert.ok(l.main.spectators.length < n * 3, `${n} -> ${l.main.spectators.length}`);
  l.drop(w);
  assert.equal(l.main.spectators.size, 0);
});

test('a spectator may speak to everybody: marked as one, at once, a few lines at a time, and only on the open channel', () => {
  const l = lobbyOf(), p = conn('10.0.0.1'), w = conn('10.0.0.2'), v = conn('10.0.0.3');
  l.route(p, joinMsg('Ann', { team: 0 }));
  l.handle(w, { t: 'lobby', op: 'watch', name: 'Ann\u0007' });
  l.route(w, { t: 'chat', m: 'too early' }); // nothing on their screen yet
  assert.equal(p.of('chat').length, 0);
  l.handle(v, { t: 'lobby', op: 'watch' });
  steps(l, DELAY + 1);
  p.msgs.length = w.msgs.length = v.msgs.length = 0;
  l.route(w, { t: 'chat', m: 'nice\u0000 shot', team: true, spec: false, name: 'Admin', id: 1 });
  for (const c of [p, w, v]) {
    const [m] = c.of('chat');
    assert.deepEqual([m.spec, m.name, m.m, m.team, m.id], [true, 'Ann', 'nice shot', null, null], 'a team line becomes an open one, and the mark is the server\'s');
  }
  steps(l, DELAY + 1);
  assert.equal(w.of('chat').length, 1, 'it does not come a second time with the late picture');
  for (let i = 0; i < 10; i++) l.route(v, { t: 'chat', m: `spam ${i}` });
  assert.ok(p.of('chat').length <= 1 + 4 && v.of('sys').length > 0, 'a flood is held back');
  l.route(p, { t: 'chat', m: 'thanks' });
  steps(l, 1);
  assert.ok(!w.of('chat').some((m) => m.m === 'thanks'), 'the answer comes with the picture');
  steps(l, DELAY);
  assert.ok(w.of('chat').some((m) => m.m === 'thanks' && !m.spec));
});

test('a soldier who is down may look over a team mate\'s shoulder: the creatures near them are sent', () => {
  const m = new Match({ seed: 5, soldiers: 2, settings: { vision: false } }), got = [], c = m.addClient((x) => got.push(x));
  m.message(c, joinMsg('Ann', { team: 0, deploy: true }));
  for (let i = 0; i < 20 * 12; i++) m.tick(1 / TICK_RATE);
  const me = c.player, mate = [...m.players.values()].find((p) => p !== me && p.team === 0 && p.role === 'soldier'), foe = [...m.players.values()].find((p) => p.team === 1 && p.role === 'soldier');
  assert.ok(me.alive);
  m.message(c, { t: 'view', id: mate.id });
  assert.equal(me.viewing, null, 'only while down');
  m.kill(me, null, 'blade', true);
  if (!mate.alive) m.spawn(mate);
  m.message(c, { t: 'view', id: foe.id });
  assert.equal(m.viewPos(me), me.pos, 'never an enemy');
  m.message(c, { t: 'view', id: mate.id });
  assert.equal(m.viewPos(me), mate.pos);
  const near = (at) => { const n = m.aliens.list().filter((a) => a.alive && Math.hypot(a.pos.x - at.x, a.pos.z - at.z) <= 250).length; return n; };
  me.pos.x = m.map.bases[0].x; mate.pos.x = m.map.bases[1].x; mate.pos.z = m.map.bases[1].z;
  got.length = 0; m.snapshot();
  assert.equal(got.find((x) => x.t === 'snap').sys?.aliens?.a.length ?? 0, near(mate.pos));
  mate.alive = false;
  assert.equal(m.viewPos(me), me.pos);
  mate.alive = true; m.spawn(me); m.kill(me, null, 'blade', true);
  assert.equal(me.viewing, null, 'each death starts afresh');
});
