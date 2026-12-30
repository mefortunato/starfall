// The practice yard's training dummy (DESIGN §17.19) and the menu's hotbar page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { practiceOptions } from '../shared/game/systems/practice.js';
import { PRACTICE } from '../shared/game/practice-data.js';
import { PROFESSIONS, PROFESSION_IDS } from '../shared/game/professions-data.js';
import { hotbarCatalog, startingActions, HOTBAR_RECORDS } from '../client/src/hotbar-catalog.js';
import { fillDefaults } from '../client/src/keybinds.js';
import { loadPracticeSetup, savePracticeSetup } from '../client/src/practice-setup.js';

const chest = (base) => ({ eq: { chest: [{ base, tier: 3, traits: [] }] } });

function yard(profession = 'aegis', setup) {
  const m = new Match(practiceOptions({ seed: 4, setup })), got = [];
  const c = m.addClient((x) => got.push(x));
  m.message(c, { t: 'join', name: 'Tester', race: 'graven', team: 0, role: 'soldier', profession });
  const run = (s) => { for (let i = 0; i < s * 20; i++) m.tick(0.05); };
  run(8);
  const me = c.player, dummy = [...m.players.values()].find((p) => p.bot);
  const listed = () => m.actions.available(me);
  return { m, c, got, run, me, dummy, listed };
}

test('the yard opens with one person and a dummy that stands, never strikes and mends itself', () => {
  const { m, run, me, dummy } = yard();
  assert.equal(m.players.size, 2);
  assert.equal(dummy.name, PRACTICE.dummy.name);
  assert.ok(me.alive && dummy.alive);
  assert.equal(dummy.maxHp, PRACTICE.dummy.hp);
  const at = { ...dummy.pos }, mine = me.hp;
  m.damagePlayer(dummy, 50, me, 'blade');
  run(1);
  assert.ok(m.practice.dealt() > 0 && m.practice.dealt() === Math.round(dummy.maxHp - dummy.hp), 'the meter counts the blow');
  run(PRACTICE.dummy.mend + 1);
  assert.equal(dummy.hp, dummy.maxHp);
  assert.ok(Math.hypot(dummy.pos.x - at.x, dummy.pos.z - at.z) < 0.5);
  assert.equal(me.hp, mine, 'nothing hit back');
});

test('every profession gets its own actions and every extra move, and the hotbar page offers each of them', () => {
  for (const prof of PROFESSION_IDS) {
    const { listed } = yard(prof), offered = new Set(hotbarCatalog(prof).flatMap((g) => g.entries.map((e) => e.id)));
    for (const id of PROFESSIONS[prof].actions) assert.ok(listed().includes(id), `${prof}: ${id}`);
    for (const id of listed()) assert.ok(offered.has(id), `${prof}: the hotbar page lacks ${id}`);
    for (const id of offered) assert.ok(HOTBAR_RECORDS[id]?.name, `${id} has no name`);
  }
});

test('swapping gear changes the actions at once, and a used-up utility comes back', () => {
  const { m, c, run, me, listed } = yard('aegis', { gear: chest('armor.graven.chest') });
  assert.ok(listed().includes('gear.shockwave'));
  m.message(c, { t: 'practice', gear: { eq: { program: [{ base: 'program.blink', tier: 1, traits: [] }], utility: [{ base: 'utility.stim', tier: 1, traits: [] }] } } });
  run(1);
  assert.ok(!listed().includes('gear.shockwave'));
  assert.ok(listed().includes('program.blink') && listed().includes('utility.stim'));
  for (let i = 0; i < 6; i++) { m.actions.use(me, 'utility.stim'); run(2); }
  assert.ok(listed().includes('utility.stim'), 'still there');
});

test('guns follow the profession, and the dummy can hold its guard up', () => {
  const { m, c, run, me, dummy } = yard('aegis', { primary: 'carbine' });
  assert.ok(!me.arsenal.items.includes('carbine'), 'guns are the Deadeye\'s');
  m.message(c, { t: 'practice', guard: true });
  run(1);
  assert.notEqual(m.guard.of(dummy).guardAt, null);
  assert.ok(yard('deadeye', { primary: 'carbine' }).me.arsenal.items.includes('carbine'));
});

test('an untouched bar is filled like a first deploy, and the yard remembers its setup', () => {
  const bar = fillDefaults({}, startingActions('herald'), HOTBAR_RECORDS, 'herald');
  assert.deepEqual([bar['1'], bar['2'], bar['6'], bar.R, bar.F], ['melee.dash', 'melee.stagger', 'prof.herald.chant', 'basic.reload', 'weapon.blade']);
  const kept = new Map(), store = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
  assert.ok(loadPracticeSetup(store).gear.eq, 'the armory\'s gear the first time');
  savePracticeSetup({ unit: 2, gear: chest('armor.graven.chest') }, store);
  assert.equal(loadPracticeSetup(store).unit, 2);
});
