// Squads and squad-only focus marks (DESIGN §17.10): the split, switching, who sees a squad mark, its cap, the bots and
// the client's squad key.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { MATCH } from '../shared/game/data.js';
import { FOCUS } from '../shared/game/focus-data.js';
import { SQUADS } from '../shared/game/squads-data.js';
import { admitMark, markVisible } from '../shared/game/focus.js';
import { markIntent } from '../client/src/focus-ui.js';

const run = (m, s) => { for (let i = 0; i < Math.round(s * 20) && !m.over; i++) m.tick(0.05); };

/** Team 0: commander and soldiers B, C, E, G; team 1: soldiers D, F, H. */
function setup() {
  const m = new Match({ seed: 5, soldiers: 0 });
  const mk = (team, role, name) => {
    const got = [];
    const c = m.addClient((msg) => got.push(msg));
    m.message(c, { t: 'join', deploy: true, name, team, role, race: 'terran', loadout: { primary: 'carbine', mender: false, grenades: false } });
    return { c, got, p: c.player };
  };
  const A = mk(0, 'commander', 'Cmdr'), B = mk(0, 'soldier', 'Bee'), C = mk(0, 'soldier', 'Cee'), E = mk(0, 'soldier', 'Eve'), G = mk(0, 'soldier', 'Gee');
  const D = mk(1, 'soldier', 'Dee'), F = mk(1, 'soldier', 'Eff'), H = mk(1, 'soldier', 'Aich');
  run(m, MATCH.firstSpawnTime + 0.5);
  const all = [B, C, E, G, D, F, H];
  for (let i = 0; i < 40 && all.some((x) => !x.p.alive); i++) run(m, 0.5);
  for (const x of all) x.p.hp = x.p.maxHp = 1e9;
  const send = (who, msg) => m.message(who.c, msg);
  const clear = () => { for (const x of [A, ...all]) x.got.length = 0; };
  const marks = (x) => x.got.filter((g) => g.t === 'mark');
  return { m, A, B, C, E, G, D, F, H, send, clear, marks };
}

test('soldiers split into two even squads; the commander has none; a person may switch, within a rate limit', () => {
  const { m, A, B, C, E, G, send, clear } = setup();
  const of = (x) => m.squads.of(x.p);
  assert.equal(of(A), null);
  assert.deepEqual([B, C, E, G].map(of), [0, 1, 0, 1]);
  assert.equal(m.welcome(B.p).sys.squads.of.length, 4, 'own team only');
  clear();
  send(B, { t: 'squad', n: 1 });
  assert.equal(of(B), 1, 'no bots to even it out: the choice stands');
  assert.ok(A.got.some((g) => g.t === 'squad' && g.id === B.p.id && g.n === 1));
  send(B, { t: 'squad', n: 9 });
  assert.equal(of(B), 1);
  for (let i = 0; i < 6; i++) send(B, { t: 'squad', n: i % 2 });
  assert.ok(B.got.some((g) => g.t === 'err' && g.m === SQUADS.text.rate));
});

test('bots move over to even the squads; people stay', () => {
  const m = new Match({ seed: 5, soldiers: 4 });
  const c = m.addClient(() => {});
  m.message(c, { t: 'join', deploy: true, name: 'Me', team: 0, role: 'soldier', race: 'terran' });
  run(m, 1);
  const mine = () => [...m.players.values()].filter((q) => q.team === 0 && q.role === 'soldier');
  const size = (n) => mine().filter((q) => m.squads.of(q) === n).length;
  const want = 1 - m.squads.of(c.player);
  m.message(c, { t: 'squad', n: want });
  assert.equal(m.squads.of(c.player), want);
  assert.ok(Math.abs(size(0) - size(1)) <= 1, `${size(0)} v ${size(1)}`);
});

test('a squad mark is seen by the squad alone: events, welcome, bot preference list and the clear', () => {
  const { m, A, B, C, E, D, send, clear, marks } = setup(); // B and E are Alpha, C is Bravo
  clear();
  send(B, { t: 'mark', id: `p${D.p.id}`, squad: true });
  assert.equal(marks(E).at(-1).sq, 0);
  assert.equal(marks(B).length, 1);
  assert.equal(marks(C).length + marks(A).length, 0);
  assert.equal(m.welcome(E.p).sys.focus.marks.length, 1);
  assert.equal(m.welcome(C.p).sys.focus.marks.length + m.welcome(A.p).sys.focus.marks.length, 0);
  assert.equal(m.focus.marksFor(E.p).length, 1);
  assert.equal(m.focus.marksFor(C.p).length, 0);
  assert.equal(m.focus.marksOf(0)[0].sq, 0, 'not a team mark');
  clear();
  send(B, { t: 'mark', id: null });
  assert.equal(marks(E).at(-1).id, null);
  assert.equal(marks(C).length, 0);
});

test('switching squads swaps the marks a soldier sees and drops their own squad mark', () => {
  const { B, C, E, D, F, send, clear, marks } = setup();
  send(B, { t: 'mark', id: `p${D.p.id}`, squad: true }); // Alpha
  send(C, { t: 'mark', id: `p${F.p.id}`, squad: true }); // Bravo
  clear();
  send(E, { t: 'squad', n: 1 });
  assert.deepEqual(marks(E).map((g) => g.id), [null, `p${F.p.id}`]);
  clear();
  send(B, { t: 'squad', n: 1 });
  assert.ok(marks(B).some((g) => g.id === null && g.by === B.p.id), 'their own squad mark ends');
});

test('the commander cannot mark for a squad; squad and team marks have separate caps', () => {
  const { m, A, D, send } = setup();
  send(A, { t: 'mark', id: `p${D.p.id}`, squad: true });
  assert.ok(A.got.some((g) => g.t === 'err' && g.id === 'mark'));
  assert.equal(m.focus.stats.placed, 0);
  let list = [];
  for (let i = 0; i < FOCUS.teamCap; i++) ({ list } = admitMark(list, { id: `p${i}`, by: i, sq: null }));
  for (let i = 0; i < FOCUS.squadCap + 1; i++) ({ list } = admitMark(list, { id: `p${i}`, by: 10 + i, sq: 0 }));
  assert.equal(list.filter((x) => x.sq === null).length, FOCUS.teamCap, 'squad marks take no team place');
  assert.equal(list.filter((x) => x.sq === 0).length, FOCUS.squadCap);
  assert.equal(markVisible({ sq: 0 }, 1), false);
  assert.equal(markVisible({ sq: null }, 1), true);
  assert.equal(markVisible({ sq: 0 }, null), false);
});

test('the squad key: clears on the same sort of mark, moves between squad and team on the other', () => {
  const hostile = () => true;
  assert.deepEqual(markIntent({ aim: 'p2', hostile, squad: true }).msg, { t: 'mark', id: 'p2', squad: true });
  assert.deepEqual(markIntent({ aim: 'p2', hostile, squad: true, mine: { id: 'p2', sq: 0 } }).msg, { t: 'mark', id: null });
  assert.deepEqual(markIntent({ aim: 'p2', hostile, mine: { id: 'p2', sq: 0 } }).msg, { t: 'mark', id: 'p2' });
  assert.deepEqual(markIntent({ aim: 'p2', hostile, squad: true, mine: { id: 'p2', sq: null } }).msg, { t: 'mark', id: 'p2', squad: true });
});
