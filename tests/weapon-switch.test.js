// Changing weapons takes a moment (arsenal.js, combat-data.js WEAPON_SWITCH), and faster hands shorten it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { yardOptions } from '../shared/game/systems/duel.js';
import { makeArsenal, selectWeapon, canFire, drawLeft } from '../shared/game/arsenal.js';
import { WEAPON_SWITCH } from '../shared/game/combat-data.js';
import { NEUTRAL_STATS } from '../shared/game/stats.js';
import { EXTRA_FX } from '../shared/game/extras-data.js';
import { UNIT_TIERS } from '../shared/game/units-data.js';
import weaponMods from '../shared/game/systems/weapon-mods.js';

const T = WEAPON_SWITCH.time;

test('a weapon just taken out cannot fire until it is drawn', () => {
  const a = makeArsenal({ unit: 1, primary: 'carbine' });
  assert.ok(selectWeapon(a, 'pistol', 10));
  assert.equal(canFire(a, 10), false);
  assert.equal(canFire(a, 10 + T - 0.05), false);
  assert.equal(canFire(a, 10 + T), true);
  assert.equal(drawLeft(a, 10 + T), 0);
  assert.equal(selectWeapon(a, 'pistol', 20), false, 'asking for the weapon in hand changes nothing');
  assert.equal(canFire(a, 20), true);
});

test('faster hands (the swap stat) shorten the draw, and gear sets that stat', () => {
  const a = makeArsenal({ unit: 1, primary: 'carbine' }, { ...NEUTRAL_STATS, swap: 0.5 });
  selectWeapon(a, 'pistol', 0);
  assert.equal(canFire(a, T / 2), true);
  const equipped = () => [{ base: 'implant.reflex', tier: 1, traits: [] }];
  const sys = weaponMods({ seed: 1, inventory: { equipped } });
  const s = sys.playerStats({ ...NEUTRAL_STATS }, {});
  assert.ok(s.swap < 0.85 && s.swap > 0.6, `reflex booster: ${s.swap}`);
  const none = weaponMods({ seed: 1, inventory: { equipped: () => [] } });
  assert.equal(none.playerStats({ ...NEUTRAL_STATS }, {}).swap, 1);
});

function yard(extras) {
  const m = new Match(yardOptions({ seed: 5, levels: [1, 1], ...(extras ? { extras: [extras, null] } : {}) }));
  while (m.duel.state !== 'fight') m.tick(0.05);
  const a = [...m.players.values()].find((p) => p.team === 0);
  a.bot.update = function idle() { this.wish.x = this.wish.z = 0; };
  m.guard.clear(a);
  return { m, a };
}

test('a swing asked for while the blade is coming out winds up that much longer', () => {
  const { m, a } = yard();
  const blade = UNIT_TIERS[0].weapon;
  a.arsenal = makeArsenal({ unit: 1, primary: 'carbine' }, a.stats);
  m.message({ player: a }, { t: 'sel', w: 'pistol' });
  m.message({ player: a }, { t: 'sel', w: blade });
  assert.equal(m.guard.swing(a), null);
  const s = m.guard.of(a).swing;
  assert.ok(Math.abs(s.impact - m.time - (T + UNIT_TIERS[0].swings.light.windup)) < 1e-6);
});

test('a Deadeye draws faster with each rank', () => {
  for (const rank of [1, 2, 3]) {
    const { a } = yard({ prof: 'deadeye', rank });
    assert.ok(Math.abs(a.stats.swap - EXTRA_FX.deadeye.swap[rank - 1]) < 1e-9, `rank ${rank}: ${a.stats.swap}`);
  }
});
