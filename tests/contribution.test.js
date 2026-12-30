// The contribution score (DESIGN 9): captures, field defence, alien kills, healing and repair.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { SYSTEMS } from '../shared/game/systems/index.js';
import { DRAFT } from '../shared/game/draft-data.js';
import { ALIENS } from '../shared/game/aliens-data.js';

const S = DRAFT.score;
function setup() {
  const m = new Match({ seed: 5, soldiers: 2, systems: SYSTEMS });
  const c = m.addClient(() => {});
  m.message(c, { t: 'join', deploy: true, name: 'Ann', team: 0, role: 'soldier' });
  return { m, p: c.player, score: () => m.draft.contribution().get(c.player.id) };
}

test('captures, defence, alien kills, healing and repair all count', () => {
  const { m, p, score } = setup();
  assert.equal(score(), 0);
  m.hook('onFieldFlip', {}, -1, 0, [p]);
  assert.equal(score(), S.capture);
  m.hook('onFieldHeld', {}, 0, [p]);
  assert.equal(score(), S.capture + S.defend);
  m.hook('onAlienKilled', { type: 'broodmother' }, p, 0);
  const before = S.capture + S.defend + ALIENS.broodmother.xp * S.alienXp;
  assert.equal(score(), before);
  const heal = (target, n) => m.hook('onAttack', p, target, { r: 1, n }, { heal: true });
  heal('p999', 200);
  heal('s1', 100);
  heal(`p${p.id}`, 500); // healing yourself is not a contribution
  assert.equal(score(), Math.round(before + 200 * S.heal + 100 * S.repair));
  assert.deepEqual(m.draft.deeds(p.id), { captures: 1, defences: 1, alienKills: 1, alienXp: ALIENS.broodmother.xp, healed: 200, repaired: 100, dominance: 0, perkPicks: 0 });
});

test('a field held to the end of a window against an attacker counts as defended', () => {
  const { m, p } = setup();
  const foe = [...m.players.values()].find((q) => q.team === 1);
  const held = [];
  m.systems.push({ id: 'spy', onFieldHeld: (f, team, who) => held.push({ team, ids: who.map((q) => q.id) }) });
  m.fields.capture(0, 0);
  const f = m.map.fields[0];
  const stand = () => {
    for (const q of m.players.values()) {
      if (q === p || q === foe) { q.alive = true; q.pos.x = f.x; q.pos.z = f.z; q.hp = q.maxHp; } else q.alive = false;
    }
  };
  // The opening window: both stand in the zone for a second, then only the holder until it closes.
  while (m.time < 181) m.tick(0.05);
  for (let i = 0; i < 20; i++) { stand(); m.tick(0.05); }
  while (m.time < 275) { stand(); foe.alive = false; m.tick(0.05); }
  assert.deepEqual(held, [{ team: 0, ids: [p.id] }]);
});

test('a held field pays its dominance to those who captured or defended it, until it changes hands', () => {
  const { m, p, score } = setup();
  m.fields.capture(0, 0, [p]);
  assert.equal(score(), S.capture);
  while (m.time < 100) m.tick(0.05);
  const d = m.draft.deeds(p.id).dominance;
  assert.ok(d > 9.5 && d < 10.5, `100 s of one field is about 10 dominance, got ${d}`);
  assert.equal(score(), Math.round(S.capture + d * S.dominance));
  m.fields.capture(0, 1);
  while (m.time < 130) m.tick(0.05);
  assert.equal(m.draft.deeds(p.id).dominance, d);
});

test('a perk the commander picks counts; an auto-pick does not', () => {
  const m = new Match({ seed: 5, soldiers: 2, systems: SYSTEMS });
  const c = m.addClient(() => {});
  m.message(c, { t: 'join', deploy: true, name: 'Cam', team: 0, role: 'commander' });
  const p = c.player, score = () => m.draft.contribution().get(p.id);
  m.tick(0.05);
  const before = score();
  m.perks.addXp(0, 150);
  m.message(c, { t: 'perk', id: m.perks.offer(0)[0].id });
  assert.equal(score(), before + S.perkPick);
  m.perks.addXp(0, 180);
  assert.ok(m.perks.offer(0));
  while (m.perks.offer(0)) m.tick(0.05);
  assert.equal(m.draft.deeds(p.id).perkPicks, 1);
});
