// Pure command rules (N.10a): permissions, priority and lock, shape checks, rate window, obedience.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mulberry32 } from '../shared/terrain.js';
import { COMMS, COMMANDS, COMMAND_KINDS, PRIORITY, OBEDIENCE } from '../shared/game/comms-data.js';
import {
  permissionError, resolveConflict, makeActive, checkCommand, rateAllow, obedienceChance, obeys, roleOf, priorityOf,
} from '../shared/game/commands.js';

const who = (id) => ({ id, name: `P${id}` });
const cmd = { k: 'rally', x: 10, z: 20, id: null };

test('the command set is fixed and priorities are ordered', () => {
  assert.deepEqual(COMMAND_KINDS.sort(), ['attack', 'clearcamp', 'clearnest', 'defend', 'focus', 'follow', 'gather', 'hold', 'need', 'rally', 'retreat']);
  assert.ok(PRIORITY.commander > PRIORITY.field && PRIORITY.field > PRIORITY.player && PRIORITY.player > PRIORITY.bot);
  assert.equal(COMMS.defaultPermission, 'everyone');
  assert.equal(roleOf({ isCommander: false, isField: true, isBot: true }), 'field');
  assert.equal(roleOf({ isBot: true }), 'bot');
});

test('permission modes', () => {
  for (const r of ['commander', 'field', 'player', 'bot']) assert.equal(permissionError('everyone', r), null);
  assert.equal(permissionError('field', 'commander'), null);
  assert.equal(permissionError('field', 'field'), null);
  assert.ok(permissionError('field', 'player'));
  assert.ok(permissionError('field', 'bot'));
  assert.equal(permissionError('commander', 'commander'), null);
  assert.ok(permissionError('commander', 'field'));
  assert.equal(permissionError('nonsense', 'player'), null, 'unknown mode falls back to the default');
});

test('conflicts: lower ignored, equal after the lock, higher at once, expiry frees it', () => {
  const act = makeActive(cmd, who(1), 'field', 100);
  assert.equal(act.by, 1);
  assert.equal(act.role, 'field');
  assert.equal(resolveConflict(null, { priority: 0 }, 100).action, 'set');
  const low = resolveConflict(act, { priority: PRIORITY.player }, 101);
  assert.equal(low.ok, false);
  assert.match(low.why, /Commander order is active/);
  assert.equal(resolveConflict(act, { priority: PRIORITY.player }, 150).ok, false, 'still active later: lower never wins');
  const same = resolveConflict(act, { priority: PRIORITY.field }, 100 + COMMS.lockSeconds - 0.1);
  assert.equal(same.ok, false);
  assert.equal(resolveConflict(act, { priority: PRIORITY.field }, 100 + COMMS.lockSeconds).action, 'replace');
  assert.equal(resolveConflict(act, { priority: PRIORITY.commander }, 100.1).action, 'replace');
  assert.equal(resolveConflict(act, { priority: PRIORITY.bot }, 100 + COMMS.expireSeconds + 1).action, 'set');
  assert.equal(priorityOf('nope'), 0);
});

test('shape checks: kinds, arena, targets, defaults from the sender', () => {
  const resolve = (id) => (id === 7 ? { x: 30, z: 40 } : null);
  assert.equal(checkCommand({ k: 'dance' }, 500, resolve).ok, false);
  assert.equal(checkCommand({ k: 'toString' }, 500, resolve).ok, false);
  assert.equal(checkCommand({ k: 'rally', x: 1e9, z: 0 }, 500, resolve).ok, false);
  assert.equal(checkCommand({ k: 'rally', x: 'a', z: 0 }, 500, resolve).ok, false);
  assert.equal(checkCommand({ k: 'rally' }, 500, resolve).ok, false, 'rally needs a place');
  assert.equal(checkCommand({ k: 'clearcamp', id: 7 }, 500, resolve).ok, false, 'clear camp needs x, z');
  const a = checkCommand({ k: 'attack', id: 7 }, 500, resolve);
  assert.deepEqual(a.cmd, { k: 'attack', x: 30, z: 40, id: 7 });
  assert.equal(checkCommand({ k: 'attack', id: 8 }, 500, resolve).ok, false);
  assert.equal(checkCommand({ k: 'focus' }, 500, resolve).ok, false, 'focus needs a target');
  assert.equal(checkCommand({ k: 'focus', id: 7 }, 500, resolve).ok, true);
  assert.deepEqual(checkCommand({ k: 'need' }, 500, resolve, { x: 5, z: 6 }).cmd, { k: 'need', x: 5, z: 6, id: null });
  assert.deepEqual(checkCommand({ k: 'retreat' }, 500, resolve).cmd, { k: 'retreat', x: null, z: null, id: null });
  for (const k of COMMAND_KINDS) assert.ok(COMMANDS[k].label);
});

test('rate window', () => {
  const s = [], lim = { count: 2, window: 10 };
  assert.ok(rateAllow(s, 0, lim)); assert.ok(rateAllow(s, 1, lim));
  assert.ok(!rateAllow(s, 2, lim));
  assert.ok(rateAllow(s, 10.5, lim), 'the oldest stamp fell out of the window');
});

test('obedience: base, hurt, mid-fight, camp-locked, seeded roll', () => {
  const base = obedienceChance({ role: 'player', k: 'attack' });
  assert.equal(base, OBEDIENCE.base);
  assert.ok(obedienceChance({ role: 'commander', k: 'attack' }) > base);
  assert.ok(obedienceChance({ role: 'bot', k: 'attack' }) < base);
  assert.ok(obedienceChance({ role: 'player', k: 'attack', hpFrac: 0.1 }) < base);
  assert.ok(obedienceChance({ role: 'player', k: 'attack', midFight: true }) < base);
  assert.ok(obedienceChance({ role: 'player', k: 'attack', campLocked: true }) < base);
  assert.ok(obedienceChance({ role: 'player', k: 'retreat', hpFrac: 0.1 }) > obedienceChance({ role: 'player', k: 'attack', hpFrac: 0.1 }));
  assert.ok(obedienceChance({ role: 'commander', inAiSquad: true }) <= OBEDIENCE.max);
  const ctx = { role: 'player', k: 'attack' };
  const run = (seed) => { const r = mulberry32(seed); return Array.from({ length: 50 }, () => obeys(ctx, r).obey); };
  assert.deepEqual(run(3), run(3), 'deterministic');
  const yes = run(9).filter(Boolean).length;
  assert.ok(yes > 30 && yes < 50);
  assert.equal(obeys(ctx, () => 0.999).obey, false);
  assert.equal(obeys(ctx, () => 0).obey, true);
});
