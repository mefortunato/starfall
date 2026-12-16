// Team Locker (DESIGN §17.12, N.5d): put / take rules, found-only, range, capacity and overflow, reservations,
// the rule, death, leaving, junk messages, and bots and the AI commander using it in an AI-only match.

import { runUntil } from './helpers/run.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { MATCH, STRUCTURES } from '../shared/game/data.js';
import { SERVICES } from '../shared/game/services-data.js';
import { LOCKER, BOT_LOCKER } from '../shared/game/locker-data.js';
import { PACK_SIZE } from '../shared/game/items.js';
import { itemRole, commanderReserve } from '../shared/game/bot-locker.js';
import { COMMANDS, defaultBindings, commandFor, setBinding } from '../client/src/keybinds.js';

const run = (m, seconds) => { for (let i = 0; i < seconds * 20 && !m.over; i++) m.tick(0.05); };
const errs = (got) => got.filter((g) => g.t === 'err' && g.id === 'locker');

/** A match without bots: soldiers A and B and a commander C on team 0 (and a soldier E on team 1). */
function setup() {
  const m = new Match({ seed: 5, soldiers: 0 });
  const mk = (team, role, name, profession) => {
    const got = [];
    const c = m.addClient((msg) => got.push(msg));
    m.message(c, { t: 'join', deploy: true, name, team, role, profession, loadout: { primary: 'carbine', mender: false, grenades: false } });
    return { c, p: c.player, got };
  };
  const A = mk(0, 'soldier', 'Ann', 'ravager'), B = mk(0, 'soldier', 'Bo', 'lifewright');
  const C = mk(0, 'commander', 'Cy'), E = mk(1, 'soldier', 'Eve', 'ravager');
  run(m, MATCH.firstSpawnTime + 0.5);
  for (const x of [A, B, E]) { assert.ok(x.p.alive); home(m, x.p); }
  return { m, A, B, C, E };
}

/** Puts p d metres from the edge of their own stronghold. */
function home(m, p, d = 3) {
  const s = m.teams[p.team].stronghold;
  p.pos.x = s.x + STRUCTURES.stronghold.radius + d;
  p.pos.z = s.z;
  p.pos.y = m.terrain.heightAt(p.pos.x, p.pos.z);
}

const found = (m, p, base = 'armor.weave.chest', tier = 1, opts = {}) => {
  const it = m.inventory.newItem({ base, tier }, opts);
  assert.ok(m.inventory.give(p, it));
  return it;
};
const send = (m, x, msg) => { m.message(x.c, msg); m.tick(0.05); run(m, LOCKER.rateLimit); };

test('locker is registered with its API and a welcome state', () => {
  const { m, A } = setup();
  assert.ok(m.locker);
  assert.deepEqual(m.locker.list(0), []);
  const w = A.got.find((g) => g.t === 'welcome');
  assert.equal(w.sys.locker.rule, LOCKER.defaultRule);
  assert.equal(w.sys.locker.cap, LOCKER.capacity);
  assert.deepEqual(w.sys.locker.items, []);
});

test('put and take: found items travel between teammates and keep uid, base, tier and traits', () => {
  const { m, A, B } = setup();
  const it = m.inventory.newItem({ base: 'armor.weave.chest', tier: 2, traits: [] });
  m.inventory.give(A.p, it);
  send(m, A, { t: 'lockerput', uid: it.uid });
  assert.equal(m.locker.list(0).length, 1);
  assert.ok(!m.inventory.invOf(A.p).pack.some((x) => x?.uid === it.uid), 'left the pack');
  const msg = B.got.filter((g) => g.t === 'lockerstate').at(-1);
  assert.equal(msg.items.length, 1);
  assert.equal(msg.items[0].by, A.p.id);
  assert.equal(msg.items[0].name, 'Ann');
  assert.equal(msg.items[0].item.uid, it.uid);

  const id = m.locker.list(0)[0].id;
  send(m, B, { t: 'lockertake', id });
  assert.equal(m.locker.list(0).length, 0);
  const got = m.inventory.invOf(B.p).pack.find((x) => x?.uid === it.uid);
  assert.ok(got);
  assert.equal(got.found, true);
  assert.equal(got.base, 'armor.weave.chest');
  assert.equal(got.tier, 2);
  assert.deepEqual([m.locker.stats.put, m.locker.stats.taken], [1, 1]);
});

test('only found items can be sent; own gear and unknown uids are refused', () => {
  const { m, A } = setup();
  const mine = found(m, A.p, 'armor.weave.chest', 1, { found: false });
  send(m, A, { t: 'lockerput', uid: mine.uid });
  assert.equal(m.locker.list(0).length, 0);
  assert.ok(m.inventory.invOf(A.p).pack.some((x) => x?.uid === mine.uid), 'still in the pack');
  assert.ok(errs(A.got).length >= 1);
  send(m, A, { t: 'lockerput', uid: 'nope' });
  assert.equal(m.locker.list(0).length, 0);
});

test('range, alive and team checks', () => {
  const { m, A, B, E } = setup();
  const it = found(m, A.p);
  home(m, A.p, SERVICES.enterRadius + 8);
  send(m, A, { t: 'lockerput', uid: it.uid });
  assert.equal(m.locker.list(0).length, 0, 'too far');
  home(m, A.p);
  send(m, A, { t: 'lockerput', uid: it.uid });
  assert.equal(m.locker.list(0).length, 1);
  const id = m.locker.list(0)[0].id;
  // The enemy cannot take it (own locker only) and a far teammate cannot either.
  send(m, E, { t: 'lockertake', id });
  assert.equal(m.locker.list(0).length, 1);
  home(m, B.p, SERVICES.enterRadius + 8);
  send(m, B, { t: 'lockertake', id });
  assert.equal(m.locker.list(0).length, 1);
  // A dead soldier cannot take it.
  home(m, B.p);
  B.p.alive = false;
  send(m, B, { t: 'lockertake', id });
  assert.equal(m.locker.list(0).length, 1);
  assert.equal(m.locker.list(1).length, 0);
});

test('taking needs a free pack slot and leaves the item in the locker otherwise', () => {
  const { m, A, B } = setup();
  const it = found(m, A.p);
  send(m, A, { t: 'lockerput', uid: it.uid });
  for (let i = 0; i < PACK_SIZE; i++) found(m, B.p, 'armor.weave.chest', 1);
  assert.ok(!m.inventory.invOf(B.p).pack.includes(null));
  send(m, B, { t: 'lockertake', id: m.locker.list(0)[0].id });
  assert.equal(m.locker.list(0).length, 1);
  assert.ok(errs(B.got).some((e) => /Pack full/.test(e.m)));
});

test('capacity: the oldest unreserved item expires; a locker of reserved items refuses', () => {
  const { m, A, C } = setup();
  const put = () => { const it = found(m, A.p); return { it, r: m.locker.put(A.p, it.uid) }; };
  const first = put();
  assert.equal(first.r, null);
  for (let i = 1; i < LOCKER.capacity; i++) assert.equal(put().r, null);
  assert.equal(m.locker.list(0).length, LOCKER.capacity);
  // Reserve the oldest: the second oldest expires instead.
  const ids = m.locker.list(0).map((e) => e.id);
  assert.equal(m.locker.reserve(0, ids[0], { prof: 'lifewright' }), null);
  assert.equal(put().r, null);
  assert.equal(m.locker.list(0).length, LOCKER.capacity);
  assert.ok(m.locker.list(0).some((e) => e.id === ids[0]), 'reserved one stays');
  assert.ok(!m.locker.list(0).some((e) => e.id === ids[1]), 'oldest unreserved expired');
  assert.equal(m.locker.stats.expired, 1);
  // Reserve everything: a put is refused and nothing is lost.
  for (const e of m.locker.list(0)) m.locker.reserve(0, e.id, { prof: 'lifewright' });
  const extra = found(m, A.p);
  assert.notEqual(m.locker.put(A.p, extra.uid), null);
  assert.ok(m.inventory.invOf(A.p).pack.some((x) => x?.uid === extra.uid));
  assert.ok(C);
});

test('reservations: for a soldier or a profession, set only by the commander', () => {
  const { m, A, B, C } = setup();
  const it = found(m, A.p);
  m.locker.put(A.p, it.uid);
  const id = m.locker.list(0)[0].id;
  // A soldier cannot reserve.
  send(m, A, { t: 'lockerres', id, to: B.p.id });
  assert.equal(m.locker.list(0)[0].res, null);
  // The commander reserves it for A (the putter): B cannot take it, A can.
  send(m, C, { t: 'lockerres', id, to: A.p.id });
  assert.deepEqual(m.locker.list(0)[0].res, { to: A.p.id, name: 'Ann' });
  assert.equal(m.locker.stats.reserved, 1);
  send(m, B, { t: 'lockertake', id });
  assert.equal(m.locker.list(0).length, 1);
  // By profession.
  send(m, C, { t: 'lockerres', id, prof: 'lifewright' });
  assert.deepEqual(m.locker.list(0)[0].res, { prof: 'lifewright' });
  send(m, A, { t: 'lockertake', id });
  assert.equal(m.locker.list(0).length, 1, 'a ravager cannot take a lifewright item');
  send(m, B, { t: 'lockertake', id });
  assert.equal(m.locker.list(0).length, 0);
  assert.ok(B.got.filter((g) => g.t === 'lockerstate').length >= 2);
});

test('reservation validation: unknown soldier, enemy soldier, unknown profession, both fields, missing item', () => {
  const { m, A, B, C, E } = setup();
  const it = found(m, A.p);
  m.locker.put(A.p, it.uid);
  const id = m.locker.list(0)[0].id;
  for (const bad of [{ to: E.p.id }, { to: 9999 }, { to: 'x' }, { prof: 'wizard' }, { prof: 7 }, { to: B.p.id, prof: 'aegis' }, { id: 77, to: B.p.id }]) {
    send(m, C, { t: 'lockerres', id, ...bad });
    if (bad.id) continue;
    assert.equal(m.locker.list(0)[0].res, null, JSON.stringify(bad));
  }
  assert.ok(errs(C.got).length >= 6);
  send(m, C, { t: 'lockerres', id, to: B.p.id });
  assert.ok(m.locker.list(0)[0].res);
  send(m, C, { t: 'lockerres', id });
  assert.equal(m.locker.list(0)[0].res, null, 'no target clears the reservation');
});

test('rule: reserved only blocks unreserved items; anyone is the default', () => {
  const { m, A, B, C } = setup();
  const it = found(m, A.p);
  m.locker.put(A.p, it.uid);
  const id = m.locker.list(0)[0].id;
  send(m, A, { t: 'lockerrule', rule: 'reserved' });
  assert.equal(m.locker.rule(0), 'anyone', 'only the commander sets it');
  send(m, C, { t: 'lockerrule', rule: 'bogus' });
  assert.equal(m.locker.rule(0), 'anyone');
  send(m, C, { t: 'lockerrule', rule: 'reserved' });
  assert.equal(m.locker.rule(0), 'reserved');
  assert.equal(B.got.filter((g) => g.t === 'lockerstate').at(-1).rule, 'reserved');
  send(m, B, { t: 'lockertake', id });
  assert.equal(m.locker.list(0).length, 1, 'unreserved item cannot be taken');
  send(m, C, { t: 'lockerres', id, to: B.p.id });
  send(m, B, { t: 'lockertake', id });
  assert.equal(m.locker.list(0).length, 0, 'reserved for B: B takes it');
});

test('a taken item is an ordinary found item: a death drops it in the backpack', () => {
  const { m, A, B } = setup();
  const it = found(m, A.p);
  m.locker.put(A.p, it.uid);
  m.locker.take(B.p, m.locker.list(0)[0].id);
  assert.ok(m.inventory.invOf(B.p).pack.some((x) => x?.uid === it.uid));
  m.kill(B.p, null, 'carbine');
  assert.equal(B.p.alive, false);
  const crate = [...m.inventory.crates.values()].find((c) => c.items.some((x) => x.uid === it.uid));
  assert.ok(crate, 'the item lies in B\'s backpack crate');
});

test('leaving clears per-player state and reservations for that soldier', () => {
  const { m, A, B, C } = setup();
  const it = found(m, A.p);
  m.locker.put(A.p, it.uid);
  const id = m.locker.list(0)[0].id;
  send(m, C, { t: 'lockerres', id, to: B.p.id });
  assert.ok(m.locker.list(0)[0].res);
  m.removePlayer(B.p);
  assert.equal(m.locker.list(0)[0].res, null);
  assert.equal(m.locker.list(0).length, 1, 'the item stays');
});

test('junk messages are refused without throwing and change nothing', () => {
  const { m, A, C } = setup();
  const it = found(m, A.p);
  m.locker.put(A.p, it.uid);
  const junk = [undefined, null, 0, -1, 1.5, NaN, Infinity, '', 'x', [], {}, [1], { uid: 1 }, true];
  for (const v of junk) {
    for (const t of ['lockerput', 'lockertake']) {
      send(m, A, { t, uid: v, id: v });
    }
    send(m, C, { t: 'lockerres', id: v, to: v, prof: v });
    send(m, C, { t: 'lockerrule', rule: v });
  }
  send(m, A, { t: 'lockerput' });
  send(m, C, { t: 'lockerrule' });
  assert.equal(m.locker.list(0).length, 1);
  assert.equal(m.locker.rule(0), 'anyone');
  assert.equal(m.locker.list(0)[0].res, null);
});

test('rate limit: a second message inside the interval is dropped', () => {
  const { m, A, B } = setup();
  const a = found(m, A.p), b = found(m, A.p);
  m.message(A.c, { t: 'lockerput', uid: a.uid });
  m.message(A.c, { t: 'lockerput', uid: b.uid });
  assert.equal(m.locker.list(0).length, 1);
  assert.ok(errs(A.got).length >= 1);
  assert.ok(B);
});

test('AI commander reserves by role: support gear for a healer profession, nothing without one', () => {
  const { m, A } = setup();
  const it = found(m, A.p, 'armor.weave.chest', 1); // families bulwark, support, precision: heal gear
  m.locker.put(A.p, it.uid);
  assert.equal(itemRole(m.locker.list(0)[0].item), 'healer');
  assert.equal(commanderReserve(m, 0), 1);
  assert.deepEqual(m.locker.list(0)[0].res, { prof: "lifewright" });
  // Without a healer on the team nothing is reserved.
  const m2 = new Match({ seed: 5, soldiers: 0 });
  const got = []; const c = m2.addClient((x) => got.push(x));
  m2.message(c, { t: 'join', deploy: true, name: 'Solo', team: 0, role: 'soldier', profession: 'ravager' });
  run(m2, MATCH.firstSpawnTime + 0.5);
  home(m2, c.player);
  const it2 = found(m2, c.player, 'armor.weave.chest', 1);
  m2.locker.put(c.player, it2.uid);
  assert.equal(commanderReserve(m2, 0), 0);
  // A reservation nobody takes is released by the AI commander after the timeout and not made again.
  m.time += BOT_LOCKER.reserveTtl + 1;
  commanderReserve(m, 0);
  assert.equal(m.locker.list(0)[0].res, null);
  assert.equal(commanderReserve(m, 0), 0);
});

test('bots in an AI-only match put spares in and take items out', () => {
  const m = new Match({ seed: 7, soldiers: 5, skill: 0.5, settings: { gearBudget: 0 } });
  run(m, MATCH.firstSpawnTime + 2);
  // A bot holding three found armours wears the best and has two spares; its teammates wear none.
  const mine = [...m.players.values()].filter((p) => p.bot && p.team === 0 && p.role === 'soldier');
  assert.ok(mine.length >= 2);
  for (const tier of [1, 2, 3]) m.inventory.give(mine[0], m.inventory.newItem({ base: 'armor.weave.chest', tier }));
  runUntil(m, 60 * 8, (x) => x.locker.stats.put > 0 && x.locker.stats.taken > 0); // T.2: stop once both have happened
  const s = m.locker.stats;
  assert.ok(s.put > 0, `puts: ${s.put}`);
  assert.ok(s.taken > 0, `takes: ${s.taken}`);
});

// ---------------------------------------------------------------- L.1: the locker key

test('the locker key: one remappable command, a free default, resolvable by the key events of both views', () => {
  const cmd = COMMANDS.filter((c) => c.id === 'locker');
  assert.equal(cmd.length, 1);
  assert.equal(cmd[0].group, 'Windows');
  const b = defaultBindings();
  assert.deepEqual(b.locker, ['Alt+KeyL', null]);
  const owners = Object.entries(b).filter(([, l]) => l.includes('Alt+KeyL')).map(([k]) => k);
  assert.deepEqual(owners, ['locker'], 'no other command shares it');
  assert.equal(commandFor(b, { code: 'KeyL', altKey: true }), 'locker');
  const re = defaultBindings();
  assert.ok(setBinding(re, 'locker', 0, 'KeyB').ok, 'remappable');
  assert.equal(commandFor(re, { code: 'KeyB' }), 'locker');
  assert.equal(commandFor(re, { code: 'KeyL', altKey: true }), null);
});
