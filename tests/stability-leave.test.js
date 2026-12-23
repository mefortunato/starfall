// R0.5: when a player leaves, the systems drop what they keyed by that player (the `onLeave` hook).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';

const run = (m, seconds) => { for (let i = 0; i < seconds * 20 && !m.over; i++) m.tick(0.05); };
function connect(m, msg) {
  const c = m.addClient(() => {});
  m.message(c, { t: 'join', name: 'Tester', race: 'terran', role: 'soldier', deploy: true, ...msg });
  return c;
}

test('onLeave: pet, services screen and team command of a departed player are dropped at once', () => {
  const m = new Match({ seed: 17, soldiers: 3, settings: { extras: false } });
  const a = connect(m, { team: 0, profession: 'beastcaller' });
  const cmd = connect(m, { team: 0, role: 'commander', name: 'Cmd' });
  run(m, 25);
  const p = a.player;
  const pet = m.pets.summon(p).pet;
  assert.ok(pet, 'a beastcaller summons a pet');
  assert.equal(m.comms.issue(cmd.player, { k: 'rally', x: 20, z: 20 }).ok, true);
  assert.equal(m.comms.activeOf(0).by, cmd.player.id);

  m.removeClient(a);
  assert.equal(m.services.isOpen(p), false);
  assert.equal(m.pets.of(p), null);
  assert.equal(m.pets.byId(pet.id), null);
  assert.equal(m.pets.readyAt(p), 0);

  m.removeClient(cmd);
  assert.equal(m.comms.activeOf(0), null, 'the departed commander\'s command is not left active');
  assert.equal(m.teams[0].commander, null);
  run(m, 10);
});

test('onLeave: a field commander appointment goes with the player', () => {
  const m = new Match({ seed: 19, soldiers: 3 });
  const cmd = connect(m, { team: 1, role: 'commander', name: 'Cmd' });
  const s = connect(m, { team: 1, name: 'Field' });
  run(m, 25);
  m.message(cmd, { t: 'fcmd', op: 'appoint', id: s.player.id, to: s.player.id });
  const before = m.comms.fieldsOf(1).length;
  m.removeClient(s);
  assert.ok(!m.comms.fieldsOf(1).includes(s.player.id));
  assert.ok(m.comms.fieldsOf(1).length <= before);
});
