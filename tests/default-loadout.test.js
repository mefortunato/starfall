// H.1: the free starter melee weapon, the smart default loadout (shared/game/default-loadout.js) at match start and respawn
// for people and bots, and the key-default rules of the permanent combat buttons.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { MATCH, WEAPONS, PRIMARIES, weaponUnlocked, loadoutCost } from '../shared/game/data.js';
import { WEAPON_COMBAT } from '../shared/game/combat-data.js';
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

test('the Service Blade is a free melee weapon, weaker than the Arc Blade, available with no building', () => {
  const w = WEAPONS.blade;
  assert.ok(w.melee && w.cost === 0 && !w.req);
  assert.ok(weaponUnlocked('blade', NONE));
  assert.ok(PRIMARIES.includes('blade'));
  assert.equal(loadoutCost({ primary: 'blade' }), 0);
  const a = WEAPON_COMBAT.arcblade, b = WEAPON_COMBAT.blade;
  assert.ok(isMelee('blade') && b.range <= a.range);
  assert.ok((b.dmg[0] + b.dmg[1]) / b.interval < (a.dmg[0] + a.dmg[1]) / a.interval, 'less damage per second than the Arc Blade');
  const ars = makeArsenal({ primary: 'blade' });
  assert.deepEqual(ars.items, ['blade', 'pistol'], 'the pistol stays as the secondary');
  assert.equal(ars.cur, 'blade');
});

test('Aegis (melee profession) never defaults to the pistol, at start or when tech and credits are short', () => {
  assert.ok(isMeleeProfession('aegis'));
  for (const [tech, credits] of [[NONE, MATCH.startCredits], [NONE, 0], [FULL, 0], [FULL, 1000], [new Set(['armory']), 100]]) {
    const l = chooseDefaultLoadout({ profession: 'aegis', tech, credits });
    assert.ok(l.primary && isMelee(l.primary), `${[...tech]} ¤${credits}: ${l.primary}`);
    assert.ok(loadoutCost(l) <= credits);
  }
  assert.equal(chooseDefaultLoadout({ profession: 'aegis', tech: NONE, credits: 160 }).primary, 'blade', 'the free blade at the start');
  assert.equal(chooseDefaultLoadout({ profession: 'aegis', tech: FULL, credits: 1000 }).primary, 'breaker', 'the best available later');
  assert.equal(chooseDefaultLoadout({ profession: 'aegis', tech: new Set(['armory']), credits: 100 }).primary, 'arcblade');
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
  assert.ok(preferredPrimaries('aegis').every(isMelee));
  assert.ok(DEFAULT_LOADOUT.meleeOrder.every((id) => isMelee(id)));
});

test('a remembered choice is kept while it is possible, and replaced by the default when it is not', () => {
  const last = { primary: 'scatter', mender: false, grenades: true };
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
  // A melee profession's remembered "sidearm only" is not kept; a ranged one's is.
  assert.equal(chooseDefaultLoadout({ profession: 'aegis', tech: NONE, credits: 100, last: { primary: null } }).primary, 'blade');
  assert.equal(chooseDefaultLoadout({ profession: 'ravager', tech: FULL, credits: 500, last: { primary: null } }).primary, null);
  // Aegis keeps a remembered melee pick.
  assert.equal(chooseDefaultLoadout({ profession: 'aegis', tech: FULL, credits: 500, last: { primary: 'arcblade', mender: false, grenades: false } }).primary, 'arcblade');
});

test('prefer: a bot style list replaces the profession list, a melee profession keeps only melee', () => {
  assert.equal(chooseDefaultLoadout({ profession: 'ravager', tech: FULL, credits: 500, prefer: ['rail', 'carbine'] }).primary, 'rail');
  assert.equal(chooseDefaultLoadout({ profession: 'ravager', tech: FULL, credits: 500, prefer: ['breaker', 'rail'] }).primary, 'breaker');
  assert.equal(chooseDefaultLoadout({ profession: 'aegis', tech: FULL, credits: 500, prefer: ['rail', 'carbine'] }).primary, 'breaker');
  assert.equal(chooseDefaultLoadout({ profession: 'ravager', tech: FULL, credits: 500, mender: true }).mender, true);
});

/** A match with one person on team 0 of `profession` who deploys at once. */
function human(profession, loadout) {
  const m = new Match({ seed: 9, soldiers: 3, systems: SYSTEMS });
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
  assert.equal(r.p.arsenal.cur, 'pistol', 'a ranged profession with nothing unlocked has the pistol');
  assert.ok(!p.loadoutChosen && !r.p.loadoutChosen);
  // An explicit pick is remembered and used on respawn when possible.
  const h = human('ravager');
  h.m.onLoadout(h.p, { primary: 'blade', mender: false, grenades: false });
  assert.ok(h.p.loadoutChosen);
  h.p.alive = false;
  h.m.spawn(h.p);
  assert.equal(h.p.arsenal.cur, 'blade');
  // A pick that is locked falls back to the default for the profession (Aegis never the pistol).
  const a = human('aegis', { primary: 'breaker', mender: false, grenades: false });
  a.p.alive = false;
  a.m.spawn(a.p);
  assert.ok(isMelee(a.p.arsenal.cur), a.p.arsenal.cur);
  // `auto` clears the pick.
  a.m.onLoadout(a.p, { auto: true });
  assert.ok(!a.p.loadoutChosen);
});

test('bots use the same function: Aegis bots always start with a melee weapon, every loadout is affordable', () => {
  const m = new Match({ seed: 7, soldiers: 12, systems: SYSTEMS });
  let aegis = 0;
  for (const p of m.players.values()) {
    if (!p.bot) continue;
    for (const [tech, credits] of [[NONE, MATCH.startCredits], [FULL, 1000], [NONE, 0]]) {
      const l = p.bot.chooseLoadout(tech, credits);
      if (p.prof === 'aegis') { aegis++; assert.ok(isMelee(l.primary), `${p.prof} bot takes ${l.primary}`); }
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
