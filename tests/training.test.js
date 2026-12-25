// The training match (DESIGN §17.22): a person is led through every step with the game's own messages, on several maps.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { trainingOptions } from '../shared/game/systems/training.js';
import { TRAINING as T, TRAINING_STEPS as STEPS, stepIndex } from '../shared/game/training-data.js';
import { canPlace } from '../shared/game/rules.js';

function pupil({ seed = 7, team = 0, race = 'terran', profession } = {}) {
  const m = new Match(trainingOptions({ seed })), got = [];
  const c = m.addClient((msg) => got.push(msg));
  m.message(c, { t: 'join', name: 'Pupil', race, team, role: 'soldier', profession });
  const me = c.player, foe = () => [...m.players.values()].find((p) => p.team !== me.team);
  const say = (msg) => m.message(c, msg);
  const run = (until, each = () => {}, limit = 60) => {
    for (let i = 0; i < limit * 20 && !until(); i++) { each(); m.tick(0.05); }
    assert.ok(until(), `timed out in step ${m.training.id} (${m.training.have}/${m.training.need})`);
  };
  /** Walk toward `at` at `v` m/s, looking at it. */
  const walk = (at, v = 6, stop = 0) => {
    if (!me.alive) return;
    const dx = at.x - me.pos.x, dz = at.z - me.pos.z, l = Math.hypot(dx, dz), s = Math.min(v * 0.05, Math.max(0, l - stop));
    const x = me.pos.x + dx / (l || 1) * s, z = me.pos.z + dz / (l || 1) * s;
    say({ t: 's', p: [x, m.terrain.heightAt(x, z), z], r: Math.atan2(-dx, -dz), pi: 0, a: 1 });
  };
  const on = (id) => () => m.training.id === id && !m.training.done;
  return { m, c, got, me, foe, say, run, walk, on, tr: m.training };
}
const fight = (P) => () => { const f = P.foe(); if (f?.alive) { P.walk(f.pos, 6, 2.2); P.say({ t: 'swing' }); } };

for (const [seed, team, race] of [[7, 0, 'terran'], [21, 1, 'graven'], [4242, 0, 'terran']]) {
  test(`every step can be done with the game's own controls (map ${seed}, side ${team})`, () => {
    const P = pupil({ seed, team, race }), { m, me, say, run, walk, on, tr, foe } = P;
    run(() => me.alive);
    assert.ok(Math.hypot(me.pos.x - tr.course.start.x, me.pos.z - tr.course.start.z) < 3, 'starts on the course');
    run(on('sprint'), () => walk(tr.course.marks[0]));
    run(on('strike'), () => walk(tr.course.marks[1], 8));
    run(() => foe().alive);
    run(on('guard'), fight(P));
    assert.ok(foe().alive, 'the partner outlasts the lesson');
    let hold = false;
    run(on('break'), () => { walk(foe().pos, 6, 2.6); if (!hold && m.guard.of(me).guardAt === null) hold = m.guard.raise(me) === null; if (m.guard.of(me).guardAt === null) hold = false; });
    m.guard.lower(me);
    run(on('duel'), () => { walk(foe().pos, 6, 2.2); if (m.guard.of(foe()).guardAt !== null) { const d = [foe().pos.x - me.pos.x, 0, foe().pos.z - me.pos.z], l = Math.hypot(...d); say({ t: 'action', id: 'melee.stagger', d: d.map((v) => v / l), ts: m.time }); } });
    run(on('loot'), fight(P), 90);
    assert.equal(me.deaths, 0);
    const crate = [...m.inventory.crates.values()][0];
    run(on('chair'), () => { walk(crate); say({ t: 'pickup', id: crate.id }); });
    assert.equal(me.alive, false, 'back on the deploy screen');
    say({ t: 'role', role: 'commander' });
    run(on('hire'));
    say({ t: 'hire' });
    run(on('build'));
    const base = m.map.bases[team];
    let spot = null;
    for (let r = 26; r < 70 && !spot; r += 4) for (let a = 0; a < 6.28 && !spot; a += 0.3) {
      const x = base.x + Math.sin(a) * r, z = base.z + Math.cos(a) * r;
      if (canPlace(m.placementContext(team), team, 'armory', x, z, 0).ok) spot = { x, z };
    }
    say({ t: 'build', type: 'armory', ...spot, rot: 0 });
    run(on('order'), undefined, 90);
    say({ t: 'order', kind: 'attack', x: 0, z: 0 });
    run(on('leave'));
    say({ t: 'role', role: 'soldier' });
    run(on('deploy'));
    assert.equal(me.alive, false, 'waits for the player to deploy');
    say({ t: 'deploy' });
    run(on('siege'));
    const hall = m.teams[1 - team].stronghold;
    assert.ok(Math.hypot(me.pos.x - hall.x, me.pos.z - hall.z) < T.siege.relay + 5, 'deployed in front of the enemy base');
    run(() => m.over, () => { walk(hall, 6, 13); say({ t: 'swing' }); }, 120);
    assert.equal(m.over.winner, team);
    assert.equal(me.deaths, 1, 'only the way back to the chair');
    assert.deepEqual([...new Set(P.got.filter((x) => x.t === 'train').map((x) => x.i))], STEPS.map((_, i) => i), 'the client heard of every step in order');
  });
}

test('skipping works at every step and ends in a win', () => {
  const { m, say, run, tr } = pupil({ seed: 3 });
  for (let i = 0; i < STEPS.length; i++) {
    run(() => tr.step === i && !tr.done);
    say({ t: 'trainskip' });
    run(() => tr.done || m.over, undefined, 5);
  }
  assert.equal(m.over?.winner, 0);
});

test('a beginner who does nothing is never killed, and nothing happens by itself', () => {
  const { m, me, say, run, tr } = pupil({ seed: 5 });
  for (const id of ['move', 'sprint', 'strike']) { run(() => tr.id === id && !tr.done); say({ t: 'trainskip' }); }
  run(() => tr.id === 'guard');
  for (let i = 0; i < 20 * 120; i++) m.tick(0.05);
  assert.equal(tr.id, 'guard');
  assert.ok(me.alive && me.hp >= me.maxHp * T.you.floor - 1);
  assert.equal(m.entities.size, 0);
  assert.equal(m.teams[1].built, 0);
});

test('each profession can do the soldier steps: everybody has a blade', () => {
  for (const profession of ['deadeye', 'mender', 'wrangler', undefined]) {
    const { me, run, m } = pupil({ profession });
    run(() => me.alive);
    assert.equal(m.guard.raise(me), null, `${profession}`);
  }
});

test('the steps are listed once and seats change through the real screens', () => {
  assert.equal(new Set(STEPS.map((s) => s.id)).size, STEPS.length);
  assert.ok(stepIndex('chair') < stepIndex('leave') && stepIndex('deploy') < stepIndex('siege'));
});
