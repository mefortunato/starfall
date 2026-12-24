import test from 'node:test';
import assert from 'node:assert/strict';
import { isMelee } from '../shared/game/melee-data.js';
import { Match } from '../shared/game/match.js';
import { MATCH } from '../shared/game/data.js';
import { selectWeapon, makeArsenal } from '../shared/game/arsenal.js';

const run = (m, seconds) => { for (let i = 0; i < Math.round(seconds * 20) && !m.over; i++) m.tick(0.05); };

test('idle alien retains aggro when shot from beyond aggro radius (within 1.6x aggro)', () => {
  const m = new Match({ seed: 1, soldiers: 0 });
  const c = m.addClient(() => {});
  m.message(c, { t: 'join', deploy: true, name: 'Sniper', team: 0, role: 'soldier' });
  run(m, MATCH.firstSpawnTime + 0.5);
  const p = c.player;

  const alien = m.aliens.list().find((a) => a.alive && a.def.speed > 0 && a.campRole === 'mob');
  assert.ok(alien, 'expected a living mobile camp alien');
  const dist = (alien.aggro ?? alien.def.aggro) + 4;
  p.pos.x = alien.pos.x + dist;
  p.pos.z = alien.pos.z;
  p.pos.y = m.terrain.heightAt(p.pos.x, p.pos.z);

  m.damageEntity(alien, 5, p, 'carbine');
  assert.equal(alien.ai.tp, p);
  run(m, 0.5);
  assert.equal(alien.ai.tp, p, 'alien must not wipe aggro on rescan');
});

test('bot with empty primary and pistol selected reloads primary out of combat', () => {
  const m = new Match({ settings: { lanes: false }, seed: 2, soldiers: 1 });
  run(m, 8);
  const bot = [...m.players.values()].find((p) => p.bot && p.alive);
  assert.ok(bot);
  let primary = bot.arsenal.items.find((w) => w !== 'pistol' && w !== 'mender' && w !== 'grenade' && !isMelee(w));
  if (!primary) { bot.arsenal = makeArsenal({ primary: 'carbine' }, m.statsOf(bot)); primary = 'carbine'; }

  bot.arsenal.ammo[primary] = 0;
  selectWeapon(bot.arsenal, 'pistol');
  assert.equal(bot.arsenal.cur, 'pistol');

  run(m, 4);
  assert.equal(bot.arsenal.cur, primary);
  assert.ok(bot.arsenal.ammo[primary] > 0, 'primary should be reloaded');
});
