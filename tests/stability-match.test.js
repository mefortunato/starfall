// R0.5: connect / disconnect / rejoin / junk-message stability of the shared match, driven in-process (the server hands
// every socket message to Match.message and every close to Match.removeClient, so this is the same code path).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';

const run = (m, seconds) => { for (let i = 0; i < seconds * 20 && !m.over; i++) m.tick(0.05); };

function connect(m, msg = {}) {
  const got = [];
  const c = m.addClient((x) => got.push(x));
  c.got = got;
  if (msg !== null) m.message(c, { t: 'join', name: 'Tester', race: 'terran', role: 'soldier', deploy: true, ...msg });
  return c;
}

/** Nothing in the match may still point at a player who is gone. */
function assertConsistent(m) {
  for (const t of m.teams) {
    if (t.commander !== null) {
      const p = m.players.get(t.commander);
      assert.ok(p, `team ${t.id} commander ${t.commander} is not a player`);
      assert.equal(p.role, 'commander');
      assert.equal(p.team, t.id);
    }
    const mine = [...m.players.values()].filter((p) => p.team === t.id && p.role === 'soldier');
    const humans = mine.filter((p) => !p.bot).length;
    assert.equal(mine.length, Math.max(m.soldiers, humans), `team ${t.id} soldier count (bots fill up to the roster, never beyond it)`);
  }
  for (const c of m.clients) if (c.player) assert.ok(m.players.get(c.player.id) === c.player, 'client points at a removed player');
  for (const p of m.players.values()) {
    if (p.client) assert.ok(m.clients.has(p.client), `player ${p.name} keeps a closed client`);
  }
}

test('soldier disconnects mid-match: bot fills in, no stale state', () => {
  const m = new Match({ seed: 3, soldiers: 3 });
  const c = connect(m, { team: 0 });
  run(m, 20);
  const id = c.player.id;
  assert.ok(m.players.get(id).alive);
  m.removeClient(c);
  assert.equal(m.players.has(id), false);
  assertConsistent(m);
  run(m, 30);
  assertConsistent(m);
  assert.equal(m.clients.size, 0);
});

test('commander disconnects: the AI takes the seat back and keeps building', () => {
  const m = new Match({ seed: 5, soldiers: 2 });
  const c = connect(m, { team: 1, role: 'commander' });
  assert.equal(m.teams[1].commander, c.player.id);
  run(m, 5);
  m.message(c, { t: 'order', kind: 'attack', x: 10, z: 10 });
  m.message(c, { t: 'mark', x: 5, z: 5 });
  m.message(c, { t: 'cmd', kind: 'attack', x: 5, z: 5 });
  const before = m.teams[1].built;
  m.removeClient(c);
  assert.equal(m.teams[1].commander, null);
  assertConsistent(m);
  run(m, 120);
  assertConsistent(m);
  assert.ok(m.teams[1].built >= before);
  const d = connect(m, { team: 1, role: 'commander', name: 'Second' });
  assert.equal(m.teams[1].commander, d.player.id);
  assertConsistent(m);
});

test('rejoin with the same name gives a fresh player and a working seat', () => {
  const m = new Match({ seed: 7, soldiers: 2 });
  let c = connect(m, { team: 0, name: 'Same', role: 'commander' });
  run(m, 10);
  for (let i = 0; i < 5; i++) {
    const oldId = c.player.id;
    m.removeClient(c);
    c = connect(m, { team: 0, name: 'Same', role: 'commander' });
    assert.notEqual(c.player.id, oldId);
    assert.equal(m.teams[0].commander, c.player.id);
    assert.equal([...m.players.values()].filter((p) => p.name === 'Same').length, 1);
    run(m, 3);
    assertConsistent(m);
  }
  assert.ok(c.got.some((x) => x.t === 'welcome'));
});

test('a second client asking for a taken commander seat becomes a soldier', () => {
  const m = new Match({ seed: 9, soldiers: 2 });
  const a = connect(m, { team: 0, role: 'commander' });
  const b = connect(m, { team: 0, role: 'commander', name: 'B' });
  assert.equal(a.player.role, 'commander');
  assert.equal(b.player.role, 'soldier');
  m.message(b, { t: 'role', role: 'commander' });
  assert.ok(b.got.some((x) => x.t === 'err'));
  assertConsistent(m);
});

test('joining twice on one connection does not create a second player', () => {
  const m = new Match({ seed: 4, soldiers: 2 });
  const c = connect(m, { team: 0 });
  const n = m.players.size;
  m.message(c, { t: 'join', name: 'Again', team: 1 });
  assert.equal(m.players.size, n);
  m.removeClient(c);
  m.removeClient(c); // double close
  assertConsistent(m);
});

test('messages before join are ignored; unknown, malformed and oversized messages never throw', () => {
  const m = new Match({ seed: 6, soldiers: 2 });
  const lurker = connect(m, null);
  const junk = [
    null, undefined, 0, 1, 'x', [], [1, 2], true, {}, { t: null }, { t: 5 }, { t: {} }, { t: '__proto__' }, { t: 'constructor' },
    { t: 'toString' }, { t: 'hasOwnProperty' }, { t: 'nope' }, { t: 's' }, { t: 'build' }, { t: 'power' },
  ];
  for (const j of junk) m.message(lurker, j);
  assert.equal(lurker.player, null);
  assert.equal(m.players.size, 2 * m.soldiers);

  const c = connect(m, { team: 0, role: 'commander' });
  const big = 'x'.repeat(100000);
  const weird = [NaN, Infinity, -Infinity, null, undefined, 'a', {}, [], 1e308, -1e308, true, big, { a: 1 }, [[1]]];
  const types = ['s', 'target', 'combat', 'attack', 'reload', 'sel', 'loadout', 'deploy', 'build', 'order', 'demolish', 'power', 'role',
    'chat', 'ping', 'cmd', 'fcmd', 'mark', 'pickup', 'drop', 'equip', 'perk', 'pperk', 'pperkReroll', 'petcmd', 'recall', 'svc', 'swap', 'action', 'cancel',
    'program', 'utility', 'join', 'welcome', 'snap', '__proto__', 'constructor'];
  const fields = ['x', 'z', 'id', 'kind', 'type', 'to', 'm', 'w', 'a', 'on', 'at', 'rot', 'sid', 'spawn', 'primary', 'slot', 'uid', 'role', 'mode', 'c', 'team', 'pick'];
  for (const t of types) {
    for (const w of weird) for (const f of fields) m.message(c, { t, [f]: w });
    m.message(c, { t });
    m.tick(0.05);
  }
  m.message(c, { t: 'chat', m: big });
  run(m, 10);
  assertConsistent(m);
  assert.ok(m.players.has(c.player.id));
});

test('rapid join/leave churn on both teams and the commander seat', () => {
  const m = new Match({ seed: 11, soldiers: 3 });
  const live = [];
  for (let i = 0; i < 400; i++) {
    const r = (i * 7919) % 11;
    if (r < 6 || !live.length) live.push(connect(m, { team: r % 3 === 0 ? null : r % 2, role: r % 4 === 0 ? 'commander' : 'soldier', name: `P${i % 5}` }));
    else {
      const c = live.splice(r % live.length, 1)[0];
      if (r === 7 && c.player) m.message(c, { t: 'role', role: c.player.role === 'commander' ? 'soldier' : 'commander' });
      m.removeClient(c);
    }
    if (i % 3 === 0) m.tick(0.05);
    if (i % 50 === 0) assertConsistent(m);
  }
  run(m, 20);
  assertConsistent(m);
  for (const c of live) m.removeClient(c);
  run(m, 20);
  assertConsistent(m);
  assert.equal(m.clients.size, 0);
  for (const t of m.teams) assert.equal(t.commander, null);
});

test('a player with pets, marks, commands and powers leaves without orphaned state', () => {
  const m = new Match({ seed: 13, soldiers: 3 });
  const a = connect(m, { team: 0, profession: 'warden' });
  const b = connect(m, { team: 0, role: 'commander', name: 'Cmd' });
  run(m, 25);
  for (const t of ['petcmd', 'mark', 'cmd', 'fcmd', 'recall', 'action']) m.message(a, { t, kind: 'attack', x: 3, z: 3, mode: 'guard', id: 'p1' });
  for (const t of ['mark', 'cmd', 'fcmd', 'power']) m.message(b, { t, kind: 'strike', x: 3, z: 3, to: a.player.id, id: a.player.id });
  run(m, 5);
  m.removeClient(a);
  m.removeClient(b);
  run(m, 60);
  assertConsistent(m);
  for (const e of m.entities.values()) {
    if (typeof e.owner === 'number') assert.ok(m.players.has(e.owner) || e.hp <= 0, `entity ${e.id} owned by a gone player`);
  }
});
