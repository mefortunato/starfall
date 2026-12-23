// B.1: Loadout weapon flow — tech gates, credit budget, brought-gear budget, weapon slot vs held weapon,
// action bar usability, and firing/attacking after deploy.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { MATCH, STRUCTURES, WEAPONS } from '../shared/game/data.js';
import { makeArsenal } from '../shared/game/arsenal.js';
import { isActionUsable } from '../client/src/actionbar-logic.js';
import { primaryLoadoutIssue } from '../client/src/loadout-logic.js';
import { fillDefaults } from '../client/src/keybinds.js';
import { makeItem } from '../shared/game/items.js';

const run = (m, seconds) => { for (let i = 0; i < seconds * 20 && !m.over; i++) m.tick(0.05); };

function setup({ tech = [], credits = 300, profession = 'trooper', loadout = null, sandbox = false, gearBudget = 0, gear = undefined } = {}) {
  const m = new Match({ seed: 11, soldiers: 0, settings: { extras: false, sandbox, gearBudget } });
  const got = [];
  const c = m.addClient((msg) => got.push(msg));
  const msg = { t: 'join', deploy: true, name: 'Tester', team: 0, role: 'soldier', profession };
  if (loadout) msg.loadout = loadout;
  if (gear !== undefined) msg.gear = gear;
  m.message(c, msg);
  const p = c.player;
  for (const r of tech) m.teams[0].tech.add(r);
  p.credits = credits;
  run(m, MATCH.firstSpawnTime + 0.5);
  assert.ok(p.alive, 'player should deploy');
  return { m, p, c, got };
}

function enemyNear(m, p, dist = 10) {
  const e = m.addPlayer({ name: 'Target', race: 'terran', team: 1 - p.team, bot: null, role: 'soldier' });
  e.alive = true; e.hp = e.maxHp = 200;
  e.arsenal = makeArsenal({ primary: null });
  const x = p.pos.x + dist, z = p.pos.z;
  e.pos = { x, y: m.terrain.heightAt(x, z) + 0.2, z };
  e.vel = { x: 0, y: 0, z: 0 };
  return e;
}

test('unlocked and affordable loadout weapon is equipped, shown in actions, and fires after deploy', () => {
  const { m, p, c, got } = setup({
    tech: ['armory'],
    credits: 200,
    loadout: { primary: 'carbine', mender: false, grenades: false },
  });
  assert.equal(p.arsenal.cur, 'carbine');
  assert.deepEqual(p.arsenal.items, ['carbine', 'blade', 'pistol']);
  const spawn = got.filter((g) => g.t === 'spawn' && g.id === p.id).at(-1);
  assert.deepEqual(spawn.items, ['carbine', 'blade', 'pistol']);
  const avail = m.actions.available(p);
  assert.ok(avail.includes('carbine.burst'), 'carbine specials available');

  const foe = enemyNear(m, p, 12);
  const beforeHp = foe.hp;
  const fid = m.combat.idOf(foe);
  m.message(c, { t: 'target', id: fid });
  m.message(c, { t: 'attack', on: true });
  run(m, 2);
  assert.ok(foe.hp < beforeHp, 'deployed carbine should deal damage when engaging enemy');
});

test('tech gate: locked weapon falls back cleanly and primaryLoadoutIssue flags it', () => {
  const issue = primaryLoadoutIssue({ primary: 'rail', tech: new Set(['armory']), credits: 300, profession: 'deadeye' });
  assert.equal(issue?.kind, 'locked');

  const { p } = setup({
    tech: [], // no armory or nanolab
    credits: 300,
    profession: 'trooper',
    loadout: { primary: 'rail', mender: false, grenades: false },
  });
  assert.notEqual(p.arsenal.cur, 'rail', 'locked railgun must not be equipped');
  assert.equal(p.arsenal.cur, 'blade', 'its unit\'s own weapon');
});

test('credit budget: unaffordable primary falls back and primaryLoadoutIssue flags cost', () => {
  const issue = primaryLoadoutIssue({ primary: 'launcher', tech: new Set(['armory', 'siege']), credits: MATCH.startCredits, profession: 'trooper' });
  assert.equal(issue?.kind, 'cost');
  assert.equal(WEAPONS.launcher.cost > MATCH.startCredits, true);

  const { p } = setup({
    tech: ['armory', 'siege'],
    credits: MATCH.startCredits, // 160 < 200
    profession: 'trooper',
    loadout: { primary: 'launcher', mender: false, grenades: false },
  });
  assert.notEqual(p.arsenal.cur, 'launcher', 'unaffordable launcher must fall back');

  // With enough credits, launcher equips and fires.
  const rich = setup({
    tech: ['armory', 'siege'],
    credits: 250,
    profession: 'trooper',
    loadout: { primary: 'launcher', mender: false, grenades: false },
  });
  assert.equal(rich.p.arsenal.cur, 'launcher');
  const foe = enemyNear(rich.m, rich.p, 15);
  const fid = rich.m.combat.idOf(foe);
  rich.m.message(rich.c, { t: 'target', id: fid });
  rich.m.message(rich.c, { t: 'attack', on: true });
  run(rich.m, 1.5);
  assert.ok(rich.p.arsenal.ammo.launcher < WEAPONS.launcher.mag, 'launcher should fire');
});

test('sandbox brought-gear budget does not block loadout weapon equip or firing', () => {
  const gear = {
    eq: { mod: [makeItem('mod.burst', 1, []), null] }, // rating 1 <= skirmish 8
    mods: {},
  };
  const { m, p, c } = setup({
    tech: ['armory'],
    credits: 200,
    sandbox: true,
    gearBudget: 8,
    gear,
    loadout: { primary: 'carbine', mender: false, grenades: false },
  });
  assert.equal(p.arsenal.cur, 'carbine');
  const foe = enemyNear(m, p, 10);
  const fid = m.combat.idOf(foe);
  m.message(c, { t: 'target', id: fid });
  m.message(c, { t: 'attack', on: true });
  run(m, 1.5);
  assert.ok(foe.hp < 200, 'weapon fires with sandbox gear equipped');

  // Over-budget gear is ignored with an err, while weapon still works.
  const over = setup({
    tech: ['armory'],
    credits: 200,
    sandbox: true,
    gearBudget: 0,
    gear,
    loadout: { primary: 'carbine', mender: false, grenades: false },
  });
  assert.ok(over.got.some((g) => g.t === 'err' && /budget/i.test(g.m)));
  assert.equal(over.p.arsenal.cur, 'carbine');
});

test('weapon slot vs held weapon: action bar marks uncarried weapons unavailable and sel switches held weapon', () => {
  const { m, p, c } = setup({
    tech: ['armory', 'nanolab'],
    credits: 300,
    loadout: { primary: 'rail', mender: false, grenades: false },
  });
  assert.equal(p.arsenal.cur, 'rail');

  // A saved layout from an earlier carbine life still has weapon.carbine in F, while arsenal has ['rail', 'pistol'].
  const layout = fillDefaults({}, ['carbine.burst', 'weapon.carbine', 'weapon.pistol', 'basic.reload'], {}, 'trooper');
  assert.equal(layout.F, 'weapon.carbine');
  assert.equal(isActionUsable('weapon.carbine', { arsenalItems: p.arsenal.items }), false, 'uncarried weapon slot must be unavailable');
  assert.equal(isActionUsable('weapon.rail', { arsenalItems: p.arsenal.items }), true, 'carried primary weapon slot is usable');
  assert.equal(isActionUsable('weapon.pistol', { arsenalItems: p.arsenal.items }), true, 'carried sidearm slot is usable');

  // Switching held weapon via sel updates p.arsenal.cur and available weapon actions.
  m.message(c, { t: 'sel', w: 'pistol' });
  assert.equal(p.arsenal.cur, 'pistol');
  assert.ok(m.actions.available(p).includes('pistol.quickdraw'));
  assert.ok(!m.actions.available(p).includes('rail.aimed'));

  m.message(c, { t: 'sel', w: 'rail' });
  assert.equal(p.arsenal.cur, 'rail');
  assert.ok(m.actions.available(p).includes('rail.aimed'));
});
