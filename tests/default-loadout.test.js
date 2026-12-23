// H.1: the free starter melee weapon, the smart default loadout (shared/game/default-loadout.js) at match start and respawn
// for people and bots, and the key-default rules of the permanent combat buttons.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { MATCH, WEAPONS, PRIMARIES, weaponUnlocked, loadoutCost } from '../shared/game/data.js';
import { WEAPON_COMBAT } from '../shared/game/combat-data.js';
import { UNIT_TIERS } from '../shared/game/units-data.js';
import { isMelee } from '../shared/game/melee-data.js';
import { makeArsenal } from '../shared/game/arsenal.js';
import { chooseDefaultLoadout, isMeleeProfession, preferredPrimaries } from '../shared/game/default-loadout.js';
import { DEFAULT_LOADOUT } from '../shared/game/default-loadout-data.js';
import { PROFESSION_IDS } from '../shared/game/professions-data.js';
import { SYSTEMS } from '../shared/game/systems/index.js';
import { COMMANDS, defaultBindings } from '../client/src/keybinds.js';

const NONE = new Set();
const FULL = new Set(['armory', 'nanolab', 'siege']);
const tick = (m, n = 1) => { for (let i = 0; i < n; i++) m.tick(0.05); };

test('nothing sells melee weapons: every soldier carries its unit\'s own, and the pistol', () => {
  assert.ok(PRIMARIES.every((id) => id === 'ram' || !isMelee(id)));
  for (const u of UNIT_TIERS) {
    assert.equal(loadoutCost({ unit: u.tier, primary: null }), u.cost);
    const ars = makeArsenal({ unit: u.tier });
    assert.deepEqual([ars.items, ars.cur], [[u.weapon, 'pistol'], u.weapon]);
    assert.deepEqual(makeArsenal({ unit: u.tier, primary: 'carbine' }).items, ['carbine', u.weapon, 'pistol']);
  }
});

test('Aegis (melee profession) defaults to the best unit it can pay for and no gun', () => {
  assert.ok(isMeleeProfession('aegis'));
  const unit = (tech, credits) => { const l = chooseDefaultLoadout({ profession: 'aegis', tech, credits }); assert.equal(l.primary, null); assert.ok(loadoutCost(l) <= credits); return l.unit; };
  assert.deepEqual([unit(NONE, MATCH.startCredits), unit(NONE, 5000), unit(FULL, 0), unit(new Set(['armory']), 5000), unit(FULL, 200), unit(FULL, 1000)], [1, 1, 1, 2, 2, 3]);
});

test('ranged professions default to a ranged weapon: the pistol (primary null) until one is unlocked', () => {
  for (const id of PROFESSION_IDS.filter((p) => !isMeleeProfession(p))) {
    assert.equal(chooseDefaultLoadout({ profession: id, tech: NONE, credits: 160 }).primary, null, id);
    const l = chooseDefaultLoadout({ profession: id, tech: FULL, credits: 1000 });
    assert.ok(l.primary && !isMelee(l.primary), `${id}: ${l.primary}`);
  }
  assert.equal(chooseDefaultLoadout({ profession: 'deadeye', tech: FULL, credits: 1000 }).primary, 'rail');
  assert.equal(chooseDefaultLoadout({ profession: 'lifewright', tech: FULL, credits: 1000 }).mender, true, 'a healer carries the mender');
  assert.equal(chooseDefaultLoadout({ profession: 'ravager', tech: FULL, credits: 1000 }).mender, false);
  assert.deepEqual(preferredPrimaries('aegis'), []);
  assert.equal(chooseDefaultLoadout({ profession: 'ravager', tech: FULL, credits: 1000 }).unit, 1, 'a person\'s credits are not spent on a unit unasked');
  assert.ok(chooseDefaultLoadout({ profession: 'ravager', tech: FULL, credits: 1000, spare: true }).unit > 1, 'a bot\'s are');
});

test('a remembered choice is kept while it is possible, and replaced by the default when it is not', () => {
  const last = { unit: 1, primary: 'scatter', mender: false, grenades: true };
  assert.deepEqual(chooseDefaultLoadout({ profession: 'ravager', tech: FULL, credits: 500, last }), last);
  // Locked (no armory): the default, not a half-kept pick.
  assert.equal(chooseDefaultLoadout({ profession: 'ravager', tech: NONE, credits: 500, last }).primary, null);
  // Too poor for the pick: the default that fits.
  const poor = chooseDefaultLoadout({ profession: 'ravager', tech: FULL, credits: 70, last });
  assert.equal(poor.primary, 'carbine');
  // Extras that no longer fit are dropped, the primary stays.
  const tight = chooseDefaultLoadout({ profession: 'ravager', tech: FULL, credits: 100, last });
  assert.equal(tight.primary, 'scatter');
  assert.equal(tight.grenades, false);
  // The unit steps down to what is possible; the gun is kept when it still fits.
  const big = { unit: 3, primary: 'carbine', mender: false, grenades: false };
  const at = (tech, credits) => { const l = chooseDefaultLoadout({ profession: 'ravager', tech, credits, last: big }); return [l.unit, l.primary]; };
  assert.deepEqual([at(FULL, 1000), at(FULL, 380), at(new Set(['armory']), 1000), at(FULL, 100)], [[3, 'carbine'], [3, null], [2, 'carbine'], [1, 'carbine']]);
  assert.equal(chooseDefaultLoadout({ profession: 'ravager', tech: FULL, credits: 500, last: { primary: null } }).primary, null);
  // Aegis keeps a remembered pick below what it could pay for.
  assert.equal(chooseDefaultLoadout({ profession: 'aegis', tech: FULL, credits: 500, last: { unit: 2, primary: null } }).unit, 2);
});

test('prefer: a bot style list replaces the profession list, a melee fighter takes only a ram from it', () => {
  assert.equal(chooseDefaultLoadout({ profession: 'ravager', tech: FULL, credits: 500, prefer: ['rail', 'carbine'] }).primary, 'rail');
  assert.equal(chooseDefaultLoadout({ profession: 'ravager', tech: FULL, credits: 500, prefer: ['ram', 'rail'], melee: true }).primary, 'ram');
  assert.equal(chooseDefaultLoadout({ profession: 'aegis', tech: FULL, credits: 500, prefer: ['rail', 'carbine'] }).primary, null);
  assert.equal(chooseDefaultLoadout({ profession: 'ravager', tech: FULL, credits: 500, mender: true }).mender, true);
});

/** A match with one person on team 0 of `profession` who deploys at once. */
function human(profession, loadout) {
  const m = new Match({ seed: 9, soldiers: 3, settings: { extras: false }, systems: SYSTEMS });
  const c = m.addClient(() => {});
  m.message(c, { t: 'join', deploy: true, name: 'Tester', race: 'terran', team: 0, role: 'soldier', profession, ...(loadout ? { loadout } : {}) });
  tick(m, MATCH.firstSpawnTime * 20 + 60);
  return { m, p: c.player, c };
}

test('match: a person who has not chosen starts with the smart default and keeps it across respawns', () => {
  const { m, p } = human('aegis');
  assert.ok(p.alive);
  assert.equal(p.arsenal.cur, 'blade', 'Aegis starts with the free blade in hand');
  assert.deepEqual(p.arsenal.items.slice(0, 2), ['blade', 'pistol']);
  const r = human('ravager');
  assert.deepEqual(r.p.arsenal.items, ['blade', 'pistol'], 'so does everyone while nothing is unlocked');
  assert.ok(!p.loadoutChosen && !r.p.loadoutChosen);
  // An explicit pick is remembered and used on respawn when possible.
  const h = human('ravager');
  h.m.teams[0].tech.add('armory'); h.p.credits = 500;
  h.m.onLoadout(h.p, { unit: 2, primary: null, mender: false, grenades: false });
  assert.ok(h.p.loadoutChosen);
  h.p.alive = false;
  h.m.spawn(h.p);
  assert.equal(h.p.arsenal.cur, 'arcblade');
  // A unit that is locked steps down.
  const a = human('aegis', { unit: 3, primary: null, mender: false, grenades: false });
  a.p.alive = false;
  a.m.spawn(a.p);
  assert.deepEqual([a.p.unit, a.p.arsenal.cur], [1, 'blade']);
  // `auto` clears the pick.
  a.m.onLoadout(a.p, { auto: true });
  assert.ok(!a.p.loadoutChosen);
});

test('bots use the same function: Aegis bots fight with their unit\'s weapon, every loadout is affordable', () => {
  const m = new Match({ seed: 7, soldiers: 12, systems: SYSTEMS });
  let aegis = 0;
  for (const p of m.players.values()) {
    if (!p.bot) continue;
    for (const [tech, credits] of [[NONE, MATCH.startCredits], [FULL, 1000], [NONE, 0]]) {
      const l = p.bot.chooseLoadout(tech, credits);
      if (p.prof === 'aegis') { aegis++; assert.ok(!l.primary || l.primary === 'ram', `${p.prof} bot takes ${l.primary}`); if (tech === FULL) assert.ok(l.unit > 1); }
      assert.ok(loadoutCost(l) <= credits);
      assert.ok(!l.primary || weaponUnlocked(l.primary, tech));
    }
  }
  assert.ok(aegis >= 3, `the sample has Aegis bots (${aegis})`);
});

// ---------------------------------------------------------------- key defaults (H.1: permanent combat buttons)

test('no default key binding is a numpad, navigation or function-only key; there are no duplicate defaults', () => {
  const b = defaultBindings(), seen = new Map();
  // Backquote: the team command menu, Semicolon: the soldier's scoreboard (every letter is taken; the Team Locker is Alt+L).
  const allowed = /^(Key[A-Z]|Digit\d|Space|Tab|Escape|Backspace|Backquote|Semicolon|Bracket(Left|Right)|Arrow(Up|Down|Left|Right)|(Shift|Control|Alt)(Left|Right))$/;
  for (const [cmd, list] of Object.entries(b)) for (const combo of list) {
    if (!combo) continue;
    const code = combo.split('+').pop();
    // Function keys are the one inherited exception (F1-F6, F10 of the original scheme); nothing new may use them.
    if (/^F\d+$/.test(code)) { assert.ok(['targetSelf', 'squad1', 'squad2', 'squad3', 'squad4', 'squad5', 'keybinds'].includes(cmd), `new function-key default: ${cmd}`); continue; }
    assert.ok(allowed.test(code), `${cmd} defaults to ${combo}`);
    assert.ok(!/^(Numpad|NumLock|Home|End|Page|Insert|Delete)/.test(code), `${cmd}: ${combo}`);
    assert.ok(!seen.has(combo), `${combo} is bound to both ${seen.get(combo)} and ${cmd}`);
    seen.set(combo, cmd);
  }
  for (const id of ['attack', 'chain']) {
    const c = COMMANDS.find((x) => x.id === id);
    assert.ok(c, id);
    assert.match(c.def[0], /^Key[A-Z]$/, `${id} defaults to a letter key`);
  }
  // Keys other systems listen to directly must stay free.
  for (const taken of ['KeyT', 'Semicolon', 'KeyP']) assert.ok(!seen.has(taken), `${taken} is used elsewhere (chat, scoreboard, perks)`);
});
