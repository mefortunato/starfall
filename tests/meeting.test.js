// Bringing soldiers together (DESIGN §17.19 F, M.4): assaults that go in as a group, routes through the team's own gates and
// past camps, what counts as a raid, the lair left asleep, and the unit bounty and cap that keep the unit what decides a fight.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { MATCH, STRUCTURES } from '../shared/game/data.js';
import { ASSAULT, HOME_ALARM } from '../shared/game/bots-data.js';
import { assaulting, raidOn } from '../shared/game/bots.js';
import { fieldFree } from '../shared/game/bot-fields.js';
import { campAvoid } from '../shared/game/bot-camps.js';
import { BOT_CAMPS as BC } from '../shared/game/bots-camps-data.js';
import { LANES } from '../shared/game/lanes-data.js';
import { UNIT_TIERS, UNIT_CAP, BOUNTY } from '../shared/game/units-data.js';
import { getRace } from '../shared/races.js';

const run = (m, s) => { for (let i = 0; i < Math.round(s * 20) && !m.over; i++) m.tick(0.05); };
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const bots = (m, t) => [...m.players.values()].filter((p) => p.team === t && p.role === 'soldier');

test('an assault takes everyone but a home guard off their errands, gathers them and sends them at the enemy base', () => {
  const m = new Match({ seed: 3, soldiers: 5 });
  run(m, MATCH.firstSpawnTime + 2);
  const ai = m.teams[0].ai;
  ai.assaultAt = -1e9;
  m.time = Math.max(m.time, ASSAULT.from);
  for (const p of bots(m, 0)) if (!p.alive) m.spawn(p);
  ai.giveOrders();
  assert.ok(ai.assault, 'under way');
  assert.equal(ai.assault.members.size, 5 - ASSAULT.homeGuard);
  const go = bots(m, 0).filter((p) => assaulting(p.bot));
  for (const p of go) {
    assert.ok(!fieldFree(p.bot), 'no field duty meanwhile');
    const g = p.bot.goal();
    assert.ok(Math.abs(g.x - m.teams[0].order.x) < 1e-6 && Math.abs(g.z - m.teams[0].order.z) < 1e-6, 'it goes where the assault goes');
  }
  const own = m.map.bases[0], foe = m.map.bases[1], rally = ai.wave.rally;
  assert.ok(flat(rally, own) < flat(rally, foe), 'the rally point is in its own half');
  for (const p of go) { p.pos.x = rally.x; p.pos.z = rally.z; }
  ai.giveOrders();
  assert.equal(ai.wave.phase, 'push', 'all there: it goes in');
  assert.ok(flat(m.teams[0].order, foe) < 30, 'at the enemy base');
  // The fallen do not trickle after it, and it ends when hardly anybody is left.
  for (const p of go.slice(0, 3)) m.kill(p, null, null, true);
  ai.giveOrders();
  assert.equal(ai.assault, null);
});

test('creatures of a camp beside a team building are not a raid', () => {
  const m = new Match({ seed: 7, soldiers: 0 });
  run(m, 1);
  const camp = m.camps.sites[0];
  m.vision = { ...m.vision, canSee: () => true };
  const s = m.build(0, 'beacon', camp.x + 20, camp.z, 0);
  if (typeof s === 'string') m.teams[0].stronghold.x = camp.x + 20, m.teams[0].stronghold.z = camp.z; // the spot is taken: move the base there
  assert.equal(raidOn(m, 0), null);
});

test('soldiers walk out through the gap in their own gate walls', () => {
  const m = new Match({ seed: 5, soldiers: 0 });
  run(m, 0.1);
  const D = LANES.defence, b = m.map.bases[1];
  for (const g of m.lanes.gates(1)) {
    const lat = D.gap / 2 + 3.75 + STRUCTURES.wall.radius, r = D.wallAt[0], walls = [];
    for (const side of [1, -1]) walls.push({ id: 900 + side, type: 'wall', team: 1, x: b.x + g.dx * r - g.dz * lat * side, z: b.z + g.dz * r + g.dx * lat * side, rot: Math.atan2(g.dx, g.dz) });
    m.nav.setStructures(walls);
    const at = { x: b.x + g.dx * (r - 12), z: b.z + g.dz * (r - 12) }, goal = { kind: 'point', x: b.x + g.dx * (r + 45), z: b.z + g.dz * (r + 45) };
    const f = m.nav.field(1, goal, m.time);
    let out = false;
    for (let i = 0; i < 400 && !out; i++) {
      const n = m.nav.next(f, at.x, at.z), d = Math.hypot(n.x - at.x, n.z - at.z) || 1;
      const x = at.x + (n.x - at.x) / d * 0.3, z = at.z + (n.z - at.z) / d * 0.3;
      for (const w of walls) {
        const c = Math.cos(w.rot), s = Math.sin(w.rot), lx = (x - w.x) * c - (z - w.z) * s, lz = (x - w.x) * s + (z - w.z) * c;
        assert.ok(Math.abs(lx) > 5 || Math.abs(lz) > 0.8, 'never through a wall');
      }
      at.x = x; at.z = z;
      out = flat(at, b) > r + 12;
    }
    assert.ok(out, 'out of the gate');
  }
});

test('walking round a camp never leaves a bot standing', () => {
  const m = new Match({ seed: 7, soldiers: 1 });
  run(m, MATCH.firstSpawnTime + 2);
  const p = bots(m, 0)[0], camp = m.camps.sites[0];
  for (let k = 0; k < 24; k++) for (const d of [BC.avoid.keep * 0.8, BC.avoid.keep + 2, BC.avoid.radius - 2]) for (let h = 0; h < 24; h++) for (const side of [-1, 1]) {
    p.pos.x = camp.x + Math.cos(k * Math.PI / 12) * d; p.pos.z = camp.z + Math.sin(k * Math.PI / 12) * d;
    p.bot.avoidSide = { [camp.id]: side };
    const [x, z] = campAvoid(p.bot, Math.cos(h * Math.PI / 12), Math.sin(h * Math.PI / 12), null);
    assert.ok(Math.hypot(x, z) >= BC.avoid.least, `moves on (${d.toFixed(0)} m, ${h})`);
  }
});

test('a kill pays a share of what the victim\'s unit cost', () => {
  const m = new Match({ seed: 3, soldiers: 1 });
  run(m, MATCH.firstSpawnTime + 2);
  const [a] = bots(m, 0), [v] = bots(m, 1);
  for (const u of UNIT_TIERS) {
    if (!v.alive) m.spawn(v);
    v.unit = u.tier; a.credits = 0;
    m.kill(v, a, 'blade');
    assert.equal(a.credits, MATCH.killCredits + Math.round(u.cost * BOUNTY.share), `unit ${u.tier}`);
  }
});

test('perks and gear together stay below a unit step, and the unit itself is not capped', () => {
  let extra = null;
  const m = new Match({ seed: 3, soldiers: 1 });
  run(m, MATCH.firstSpawnTime + 2);
  const p = bots(m, 0)[0], perks = m.systems.find((s) => s.id === 'pperks'), was = perks.playerStats;
  perks.playerStats = (s, q) => { const o = was(s, q); return extra ? { ...o, maxHp: o.maxHp + extra.hp, dmgPlayers: o.dmgPlayers * extra.dmg } : o; };
  p.unit = 3;
  const base = { ...m.refreshStats(p) };
  extra = { hp: 500, dmg: 3 };
  const s = m.refreshStats(p), hp = getRace(p.race).hp;
  assert.ok(s.maxHp - base.maxHp <= hp * UNIT_CAP.health + 1, 'health capped');
  assert.ok(s.maxHp >= UNIT_TIERS[2].hp + Math.floor(hp * UNIT_CAP.health) - 1, 'on top of the unit');
  assert.ok(s.dmgPlayers / base.dmgPlayers <= 1 + UNIT_CAP.damage + 1e-9, 'damage capped');
  assert.ok(hp * UNIT_CAP.health < UNIT_TIERS[1].hp, 'less than a unit step');
});

test('enemies seen at the base call everyone home, also from an assault and a field', () => {
  const m = new Match({ seed: 3, soldiers: 5 });
  run(m, MATCH.firstSpawnTime + 2);
  const ai = m.teams[0].ai, home = m.map.bases[0];
  m.time = Math.max(m.time, ASSAULT.from);
  for (const p of [...bots(m, 0), ...bots(m, 1)]) if (!p.alive) m.spawn(p);
  ai.assaultAt = -1e9;
  ai.giveOrders();
  assert.ok(ai.assault);
  m.vision = { ...m.vision, canSee: () => true };
  const put = (p, d) => { p.pos.x = home.x + d; p.pos.z = home.z; };
  const foes = bots(m, 1);
  put(foes[0], HOME_ALARM.range * 0.6);
  ai.giveOrders();
  assert.ok(ai.assault, 'one passer-by does not call it off');
  put(foes[1], HOME_ALARM.range * 0.7);
  ai.giveOrders();
  assert.equal(ai.assault, null);
  assert.equal(m.teams[0].order.kind, 'defend');
  for (const p of bots(m, 0)) {
    assert.ok(!fieldFree(p.bot), 'nobody on field duty');
    if (p.bot.cmd || p.bot.trip) continue;
    const g = p.bot.goal();
    assert.ok(foes.slice(0, 2).some((q) => flat(g, q.pos) < 1), 'heading for the attackers');
  }
});
