// The comms system (N.10a): permissions, priority and lock conflicts, field commanders, rate limit, rejected senders,
// team isolation, the AI commander's field commander, and a small deterministic script.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { MATCH } from '../shared/game/data.js';
import { COMMS } from '../shared/game/comms-data.js';

const run = (m, s) => { for (let i = 0; i < Math.round(s * 20) && !m.over; i++) m.tick(0.05); };
const last = (got, t) => got.filter((g) => g.t === t).at(-1);

/** Team 0: a human commander A, soldiers B and C; team 1: soldier D. No bots. */
function setup() {
  // N.6c: this test assumes structures build themselves and a bare start (construction 'auto'); sites have their own tests in construction.test.js
  const m = new Match({ settings: { construction: 'auto' }, seed: 5, soldiers: 0 });
  const mk = (team, role, name) => {
    const got = [];
    const c = m.addClient((msg) => got.push(msg));
    m.message(c, { t: 'join', deploy: true, name, team, role, loadout: { primary: 'carbine', mender: false, grenades: false } });
    return { c, got, p: c.player };
  };
  const A = mk(0, 'commander', 'Cmdr'), B = mk(0, 'soldier', 'Bee'), C = mk(0, 'soldier', 'Cee'), D = mk(1, 'soldier', 'Dee');
  run(m, MATCH.firstSpawnTime + 0.5);
  for (const x of [B, C, D]) assert.ok(x.p.alive);
  const cmd = (who, msg) => m.message(who.c, { t: 'cmd', ...msg });
  const fcmd = (who, msg) => m.message(who.c, { t: 'fcmd', ...msg });
  return { m, A, B, C, D, cmd, fcmd };
}
const errs = (x) => x.got.filter((g) => g.t === 'err' && (g.id === 'cmd' || g.id === 'fcmd')).map((g) => g.m);

test('welcome carries permission, field commanders and the active command (own team only)', () => {
  const { m, A, B } = setup();
  assert.equal(m.comms.permOf(0), 'everyone');
  const w = m.welcome(B.p).sys.comms;
  assert.deepEqual(w, { perm: 'everyone', fields: [], active: { k: null } });
  A.got.length = 0;
  assert.equal(m.comms.issue(A.p, { k: 'rally', x: 50, z: 50 }).ok, true);
  assert.equal(m.welcome(B.p).sys.comms.active.k, 'rally');
});

test('default everyone: a player command goes to the team only and records the sender', () => {
  const { m, A, B, C, D, cmd } = setup();
  for (const x of [A, B, C, D]) x.got.length = 0;
  cmd(B, { k: 'attack', x: 100, z: -40 });
  const ev = last(A.got, 'cmdinfo');
  assert.deepEqual({ k: ev.k, x: ev.x, z: ev.z, by: ev.by, name: ev.name, role: ev.role }, { k: 'attack', x: 100, z: -40, by: B.p.id, name: 'Bee', role: 'player' });
  assert.ok(last(C.got, 'cmdinfo'));
  assert.equal(last(D.got, 'cmdinfo'), undefined, 'the other team never hears it');
  assert.equal(m.comms.activeOf(1), null);
  assert.equal(m.welcome(D.p).sys.comms.active.k, null);
  assert.equal(m.comms.stats.issued, 1);
});

test('equal priority: locked for lockSeconds, then replaced; the marker names the new sender', () => {
  const { m, B, C, cmd } = setup();
  cmd(B, { k: 'attack', x: 10, z: 10 });
  cmd(C, { k: 'defend', x: 20, z: 20 });
  assert.equal(m.comms.activeOf(0).k, 'attack');
  assert.match(errs(C).at(-1), /just given/);
  assert.equal(m.comms.stats.ignored, 1);
  run(m, COMMS.lockSeconds + 0.1);
  cmd(C, { k: 'defend', x: 20, z: 20 });
  assert.equal(m.comms.activeOf(0).k, 'defend');
  assert.equal(m.comms.activeOf(0).by, C.p.id);
  assert.equal(m.comms.stats.replaced, 1);
});

test('priority: commander and field commander override at once; lower is ignored with a reason', () => {
  const { m, A, B, C, cmd, fcmd } = setup();
  fcmd(A, { op: 'appoint', id: B.p.id });
  cmd(C, { k: 'rally', x: 1, z: 1 });
  cmd(B, { k: 'attack', x: 5, z: 5 }); // field > player: replaces inside the lock
  assert.equal(m.comms.activeOf(0).by, B.p.id);
  assert.equal(m.comms.activeOf(0).role, 'field');
  cmd(C, { k: 'hold' });
  assert.equal(m.comms.activeOf(0).k, 'attack');
  assert.match(errs(C).at(-1), /Commander order is active/);
  cmd(A, { k: 'defend', x: 9, z: 9 });
  assert.equal(m.comms.activeOf(0).role, 'commander');
  cmd(B, { k: 'attack', x: 5, z: 5 });
  assert.equal(m.comms.activeOf(0).role, 'commander', 'a field commander cannot override the commander');
  run(m, COMMS.expireSeconds + 1);
  assert.equal(m.comms.activeOf(0), null, 'expired');
  cmd(C, { k: 'hold' });
  assert.equal(m.comms.activeOf(0).k, 'hold');
});

test('permission modes: field commanders only, nobody but the commander', () => {
  const { m, A, B, C, cmd, fcmd } = setup();
  fcmd(A, { op: 'appoint', id: B.p.id });
  fcmd(A, { op: 'perm', perm: 'field' });
  assert.equal(m.comms.permOf(0), 'field');
  cmd(C, { k: 'hold' });
  assert.equal(m.comms.activeOf(0), null);
  assert.match(errs(C).at(-1), /field commanders/);
  cmd(B, { k: 'hold' });
  assert.equal(m.comms.activeOf(0).by, B.p.id);
  fcmd(A, { op: 'perm', perm: 'commander' });
  run(m, COMMS.lockSeconds + 0.1);
  cmd(B, { k: 'need' });
  assert.match(errs(B).at(-1), /Only the commander/);
  cmd(A, { k: 'rally', x: 3, z: 3 });
  assert.equal(m.comms.activeOf(0).by, A.p.id);
  fcmd(A, { op: 'perm', perm: 'bogus' });
  assert.equal(m.comms.permOf(0), 'commander');
  assert.ok(m.comms.stats.refused >= 2);
});

test('field commanders: appoint, revoke, max, commander only, own team only, kept through death, dropped on leave', () => {
  const { m, A, B, C, D, fcmd } = setup();
  A.got.length = 0; D.got.length = 0;
  fcmd(B, { op: 'appoint', id: C.p.id }); // not the commander
  assert.deepEqual(m.comms.fieldsOf(0), []);
  assert.match(errs(B).at(-1), /commander/);
  fcmd(A, { op: 'appoint', id: D.p.id }); // enemy
  assert.deepEqual(m.comms.fieldsOf(0), []);
  fcmd(A, { op: 'appoint', id: B.p.id });
  fcmd(A, { op: 'appoint', id: C.p.id });
  assert.deepEqual(m.comms.fieldsOf(0).sort(), [B.p.id, C.p.id].sort());
  assert.deepEqual(last(A.got, 'fcmd').fields.sort(), [B.p.id, C.p.id].sort());
  assert.equal(last(D.got, 'fcmd'), undefined);
  assert.equal(m.comms.roleOf(B.p), 'field');
  // death does not revoke
  B.p.alive = false;
  assert.ok(m.comms.fieldsOf(0).includes(B.p.id));
  B.p.alive = true;
  fcmd(A, { op: 'revoke', id: B.p.id });
  assert.deepEqual(m.comms.fieldsOf(0), [C.p.id]);
  assert.equal(m.comms.roleOf(B.p), 'player');
  m.removePlayer(C.p);
  run(m, 0.1);
  assert.deepEqual(m.comms.fieldsOf(0), [], 'a leaver loses the role');
  assert.equal(m.comms.stats.appointed, 2);
  assert.equal(m.comms.stats.revoked, 1);
});

test('rate limit per sender, and rejected senders and shapes', () => {
  const { m, B, C, D, cmd } = setup();
  const n = COMMS.rate.perSender.count;
  for (let i = 0; i < n + 2; i++) cmd(B, { k: 'rally', x: i, z: 0 });
  assert.match(errs(B).at(-1), /Too many/);
  run(m, COMMS.rate.perSender.window + 0.1);
  cmd(B, { k: 'rally', x: 1, z: 1 });
  assert.ok(m.comms.activeOf(0));
  // dead soldier
  const E = { ...D };
  D.p.alive = false;
  cmd(D, { k: 'hold' });
  assert.notEqual(m.comms.activeOf(1)?.by, D.p.id, 'refused (the AI commander may hold the slot: N.10b mirrors its order)');
  assert.match(errs(D).at(-1), /cannot give commands/);
  D.p.alive = true;
  // bad kind, outside the arena, bad target, own-team focus
  for (const bad of [{ k: 'dance' }, { k: 'rally', x: 5000, z: 0 }, { k: 'rally', x: NaN, z: 0 }, { k: 'focus', id: 999999 }, { k: 'focus', id: D.p.id }, { k: 'follow', id: B.p.id }, { k: 'attack' }]) {
    const before = m.comms.stats.issued;
    cmd(D, bad);
    assert.equal(m.comms.stats.issued, before, JSON.stringify(bad));
    run(m, COMMS.rate.perSender.window + 0.1);
  }
  // follow a teammate, focus an enemy
  cmd(B, { k: 'follow', id: C.p.id });
  assert.equal(m.comms.activeOf(0).k, 'follow');
  assert.ok(E);
});

test('the AI commander appoints its best bot as a field commander and keeps the default permission', () => {
  // N.6c: this test assumes structures build themselves and a bare start (construction 'auto'); sites have their own tests in construction.test.js
  const m = new Match({ settings: { construction: 'auto' }, seed: 7, soldiers: 4 });
  run(m, 2);
  m.players.forEach((p) => { if (p.team === 0 && p.bot) { p.kills = p.id; } });
  run(m, 6);
  const f = m.comms.fieldsOf(0);
  assert.equal(f.length, 1);
  const bots = [...m.players.values()].filter((p) => p.team === 0 && p.bot);
  assert.equal(f[0], Math.max(...bots.map((p) => p.id)), 'the best-rated bot (most kills)');
  assert.equal(m.comms.roleOf(m.players.get(f[0])), 'field');
  assert.equal(m.comms.permOf(0), 'everyone');
  assert.equal(m.comms.fieldsOf(1).length, 1);
});

test('a small deterministic script: bots call, the AI commander and a field commander use the team slot (N.10b scopes)', () => {
  // N.6c: this test assumes structures build themselves and a bare start (construction 'auto'); sites have their own tests in construction.test.js
  const m = new Match({ settings: { construction: 'auto' }, seed: 11, soldiers: 4 });
  run(m, MATCH.firstSpawnTime + 1);
  const fields = new Set(m.comms.fieldsOf(0));
  const bots = [...m.players.values()].filter((p) => p.team === 0 && p.bot && p.alive && !fields.has(p.id));
  assert.ok(bots.length >= 3);
  const [a, b, c] = bots;
  const before = { ...m.comms.stats, byRole: { ...m.comms.stats.byRole } };
  assert.equal(m.comms.issue(a, { k: 'rally', x: 10, z: 10 }).scope, 'call', 'a plain bot calls, it never takes the team slot');
  assert.equal(m.comms.callOf(a.id).k, 'rally');
  assert.equal(m.comms.issue(b, { k: 'need' }).scope, 'call', 'calls never conflict');
  const seat = m.teams[0].ai.seat;
  m.comms.issue(seat, { k: 'attack', x: 200, z: 0 });
  assert.equal(m.comms.activeOf(0).k, 'attack');
  assert.equal(m.comms.activeOf(0).role, 'ai');
  assert.equal(m.comms.issue(c, { k: 'hold' }).scope, 'call');
  assert.equal(m.comms.activeOf(0).k, 'attack', 'a bot call leaves the AI commander\'s command in place');
  const s = m.comms.stats;
  assert.equal(s.calls - before.calls, 3);
  assert.equal(s.byRole.bot - before.byRole.bot, 3);
  assert.ok(s.byRole.ai > before.byRole.ai);
});

test('direct commands (to): own slot per receiver, team slot untouched, bots cannot send them', () => {
  const { m, A, B, C, D } = setup();
  assert.equal(m.comms.issue(A.p, { k: 'rally', x: 5, z: 5 }).scope, 'team');
  B.got.length = 0;
  const r = m.comms.issue(A.p, { k: 'clearcamp', x: 20, z: 20, to: B.p.id });
  assert.equal(r.scope, 'direct');
  assert.equal(m.comms.directOf(B.p.id).k, 'clearcamp');
  assert.equal(m.comms.activeOf(0).k, 'rally');
  assert.equal(last(B.got, 'cmdinfo').to, B.p.id);
  assert.equal(m.comms.issue(C.p, { k: 'hold', to: B.p.id }).ok, false, 'a player cannot override the commander\'s direct command');
  assert.equal(m.comms.issue(A.p, { k: 'hold', to: D.p.id }).ok, false, 'not an enemy');
  assert.equal(m.comms.issue(A.p, { k: 'hold', to: A.p.id }).ok, false, 'not a commander');
});

test('typed target ids: attack with s<id> resolves the structure even when a soldier has the same number', () => {
  const { m, A, B, C, D, cmd } = setup();
  // Find an enemy structure whose number is also a living soldier's id (both id spaces are small integers).
  const clash = [...m.structures.values()].find((s) => s.team === 1 && s.hp > 0 && m.players.has(s.id));
  assert.ok(clash, 'a structure id that is also a player id exists');
  const pl = m.players.get(clash.id);
  cmd(B, { k: 'attack', id: `s${clash.id}` });
  let a = m.comms.activeOf(0);
  assert.equal(a.k, 'attack');
  assert.equal(a.idk, 'structure');
  assert.deepEqual([a.x, a.z], [Math.round(clash.x * 10) / 10, Math.round(clash.z * 10) / 10]);
  assert.equal(last(C.got, 'cmdinfo').idk, 'structure');
  run(m, COMMS.rate.perSender.window + COMMS.lockSeconds + 0.1);
  // The same number as a player id resolves the player, and the explicit kind works for plain numbers.
  if (pl.alive && pl.pos) {
    cmd(B, { k: 'attack', id: `p${pl.id}` });
    a = m.comms.activeOf(0);
    assert.equal(a.idk, 'player');
    assert.deepEqual([a.x, a.z], [Math.round(pl.pos.x * 10) / 10, Math.round(pl.pos.z * 10) / 10]);
    run(m, COMMS.rate.perSender.window + COMMS.lockSeconds + 0.1);
  }
  cmd(B, { k: 'attack', id: clash.id, kind: 'structure' });
  assert.equal(m.comms.activeOf(0).idk, 'structure');
  // A typed id never falls through to the other space: s<player id that is no structure> is refused.
  run(m, COMMS.rate.perSender.window + COMMS.lockSeconds + 0.1);
  const before = m.comms.stats.issued;
  cmd(D, { k: 'attack', id: 's99999' });
  assert.equal(m.comms.stats.issued, before);
});
