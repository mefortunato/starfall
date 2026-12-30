// A deploy lets matches finish: while the server drains, a battle being played goes on and nothing new starts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createLobby } from '../server/lobby.js';
import { loadConfig } from '../server/config.js';
import { DRAIN_TEXT } from '../server/lobby-data.js';

const lobbyWith = (over = {}) => createLobby({ cfg: loadConfig({}, { soldiers: 2, restartDelay: 0, ...over }) });
const person = () => {
  const c = { msgs: [], addr: '', account: null, join: null, entry: null, client: null };
  c.send = (m) => c.msgs.push(m);
  return c;
};
const join = (lobby, c) => lobby.route(c, { t: 'join', name: 'p', race: 'terran', role: 'soldier' });
const win = (lobby) => { lobby.main.match.over = { winner: 0, time: 60, stats: [] }; lobby.step(); };
const heard = (c, m) => c.msgs.some((x) => x.t === 'sys' && x.m === m);
const refused = (c) => c.msgs.some((x) => x.t === 'lobby' && x.code === 'updating');

test('a server with nobody playing has nothing to wait for, and starts nothing while it drains', () => {
  const lobby = lobbyWith();
  lobby.ensureMain();
  lobby.drain();
  assert.equal(lobby.busy(), 0);
  const c = person();
  assert.equal(join(lobby, c), false);
  assert.ok(refused(c));
  const d = person();
  lobby.handle(d, { t: 'lobby', op: 'create' });
  assert.ok(refused(d));
  assert.equal(lobby.size, 1);
});

test('a match being played is waited for, can still be joined, and is not followed by another', () => {
  const lobby = lobbyWith({ endedCloseSeconds: 3600 });
  const a = person();
  assert.equal(join(lobby, a), true);
  lobby.drain();
  assert.ok(heard(a, DRAIN_TEXT.waiting));
  assert.equal(lobby.busy(), 1);
  const b = person();
  assert.equal(join(lobby, b), true);
  assert.ok(heard(b, DRAIN_TEXT.waiting));
  const match = lobby.main.match;
  win(lobby);
  assert.ok(heard(a, DRAIN_TEXT.over));
  assert.equal(lobby.busy(), 1, 'the end screen has its time');
  lobby.sweep(Date.now() + 60e3);
  assert.equal(lobby.main.match, match, 'no next match');
});

test('the wait is over once the end screen has had its time', () => {
  const lobby = lobbyWith({ endedCloseSeconds: 0 });
  join(lobby, person());
  lobby.drain();
  win(lobby);
  assert.equal(lobby.busy(), 0);
});

test('somebody who drops has the rejoin grace; then nobody is waited for', () => {
  const lobby = lobbyWith({ emptyCloseSeconds: 60 });
  const a = person();
  join(lobby, a);
  lobby.drain();
  lobby.drop(a);
  assert.equal(lobby.busy(), 1);
  assert.equal(lobby.busy(Date.now() + 61e3), 0);
  const back = person();
  assert.equal(join(lobby, back), true, 'back within the grace');
  lobby.drop(back);
  lobby.sweep(Date.now() + 61e3);
  assert.equal(lobby.busy(), 0);
});

test('without a drain the public match restarts as before', () => {
  const lobby = lobbyWith();
  join(lobby, person());
  const match = lobby.main.match;
  win(lobby);
  lobby.sweep(Date.now() + 1000);
  assert.notEqual(lobby.main.match, match);
});

test('DRAIN_MINUTES is off by default and bounded', () => {
  assert.equal(loadConfig({}).drainMinutes, 0);
  assert.equal(loadConfig({ DRAIN_MINUTES: '45' }).drainMinutes, 45);
  assert.equal(loadConfig({ DRAIN_MINUTES: '999' }).drainMinutes, 110);
});
