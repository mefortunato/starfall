import test from 'node:test';
import assert from 'node:assert/strict';
import { factionOf, classifyMaterial, flashLevel, deathFade, tookDamage } from '../client/src/actor-look.js';
import { ACTOR_LOOK, FACTION_LOOK } from '../client/src/actor-look-data.js';
import { TEAM_SHADES } from '../shared/game/data.js';
import { PRESETS } from '../client/src/quality.js';

test('every team shade maps to its faction, other colours to none', () => {
  for (const c of TEAM_SHADES[0]) assert.equal(factionOf(c), 'aurex', c);
  for (const c of TEAM_SHADES[1]) assert.equal(factionOf(c), 'unbound', c);
  assert.equal(factionOf('#38f2ff'), null);
  assert.equal(factionOf('#808080'), null);
  assert.equal(factionOf(null), null);
});

test('material classification keeps skin, eyes and hair out of the armour tint', () => {
  assert.equal(classifyMaterial('Human.body'), 'skin');
  assert.equal(classifyMaterial('Human.low-poly'), 'eye');
  assert.equal(classifyMaterial('Human.eyebrow010'), 'hair');
  assert.equal(classifyMaterial('Human.eyelashes01'), 'hair');
  assert.equal(classifyMaterial('Human.ponytail01'), 'hair');
  assert.equal(classifyMaterial('Human.short02'), 'hair');
  assert.equal(classifyMaterial('Human.shoes06'), 'shoes');
  for (const n of ['Human.matcreator_mc-bodysuit-2021', 'Human.matcreator_mc-scifi-armor_jupiter7', 'Human.donitz_monk_robe',
    'Human.thegreatengineer_galactic_warrior_uniform', 'Human.matcreator_mc-skinsuit_2022']) assert.equal(classifyMaterial(n), 'armour', n);
});

test('hit flash lasts 0.1-0.2 s and fades out', () => {
  assert.ok(ACTOR_LOOK.hitFlash >= 0.1 && ACTOR_LOOK.hitFlash <= 0.2);
  assert.equal(flashLevel(0), 1);
  assert.ok(flashLevel(ACTOR_LOOK.hitFlash / 2) > 0 && flashLevel(ACTOR_LOOK.hitFlash / 2) < 1);
  assert.equal(flashLevel(ACTOR_LOOK.hitFlash), 0);
  assert.equal(flashLevel(Infinity), 0);
});

test('death dissolve: 0.8-1.2 s, starts at zero, monotonic, ends at exactly 1, no jump', () => {
  assert.ok(ACTOR_LOOK.deathFade >= 0.8 && ACTOR_LOOK.deathFade <= 1.2);
  assert.equal(deathFade(0), 0);
  assert.equal(deathFade(ACTOR_LOOK.deathDelay), 0);
  let prev = 0;
  for (let t = 0; t < 3; t += 0.01) {
    const f = deathFade(t);
    assert.ok(f >= prev && f - prev < 0.06, `step at ${t}`);
    prev = f;
  }
  assert.equal(deathFade(ACTOR_LOOK.deathDelay + ACTOR_LOOK.deathFade), 1);
  // The body is hidden by the game at 3 s: the dissolve must be complete well before.
  assert.ok(ACTOR_LOOK.deathDelay + ACTOR_LOOK.deathFade < 3);
});

test('only hp drops count as damage', () => {
  assert.equal(tookDamage(100, 90), true);
  assert.equal(tookDamage(100, 100), false);
  assert.equal(tookDamage(90, 100), false);
  assert.equal(tookDamage(undefined, 100), false);
});

test('faction palettes: accent on trim only, gold and ember never mix', () => {
  assert.equal(FACTION_LOOK.aurex.accent, '#ffcf5a');
  assert.equal(FACTION_LOOK.unbound.accent, '#ff6a3d');
  assert.notEqual(FACTION_LOOK.aurex.accent, FACTION_LOOK.unbound.accent);
  assert.ok(FACTION_LOOK.aurex.plateMix <= 1 && FACTION_LOOK.unbound.plateMix <= 1);
});

test('presets carry the actor look fields; Low keeps the blob and the real shadows take over above it', () => {
  for (const p of Object.values(PRESETS)) {
    assert.ok(p.rimLight >= 0 && p.rimLight <= 1, `${p.name} rimLight`);
    assert.ok(['blob', 'none'].includes(p.contactShadow), `${p.name} contactShadow`);
    assert.equal(p.contactShadow === 'blob', !p.shadows, `${p.name}: blob exactly when there are no real shadows`);
  }
});
