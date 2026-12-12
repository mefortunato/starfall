import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { WEAPONS } from '../shared/game/data.js';
import { isMelee } from '../shared/game/melee-data.js';
import { getBase } from '../shared/game/items.js';
import { WEAPON_MODELS, MODEL_SOCKETS, TIER_LOOK, KIT_MODELS, GUN_PALETTE } from '../client/src/weapon-models-data.js';
import { gunSpec, modelFor, modelsOf, clampTier, procGunRequested, weaponTier } from '../client/src/weapon-models-logic.js';

const held = Object.keys(WEAPONS).filter((id) => !isMelee(id));   // melee models are Q.9

test('every ranged weapon id has a model entry with sockets', () => {
  for (const id of held) {
    assert.ok(WEAPON_MODELS[id], `${id} has a model entry`);
    for (const model of modelsOf(id)) {
      const s = MODEL_SOCKETS[model];
      assert.ok(s, `${model} has sockets`);
      for (const k of ['grip', 'muzzle', 'eject']) assert.equal(s[k].length, 3, `${model}.${k}`);
      assert.ok(s.muzzle[0] > s.grip[0], `${model}: the muzzle is in front of the grip`);
    }
  }
});

test('tier variants resolve, tiers are clamped, and upgrades add sights', () => {
  for (const id of held) {
    for (let t = 1; t <= 5; t++) {
      const spec = gunSpec(id, t);
      assert.ok(spec, `${id} tier ${t}`);
      assert.equal(spec.tier, t);
      assert.ok(KIT_MODELS.includes(spec.model));
      for (const p of spec.parts) assert.ok(KIT_MODELS.includes(p.name));
    }
    assert.equal(modelFor(id, 0), modelFor(id, 1));
    assert.equal(modelFor(id, 9), modelFor(id, 5));
    assert.equal(modelFor(id, 'x'), modelFor(id, 1));
  }
  assert.equal(clampTier(3.7), 3);
  assert.notEqual(modelFor('carbine', 1), modelFor('carbine', 4), 'a high tier swaps the model');
  assert.equal(gunSpec('carbine', 1).parts.length, 0);
  assert.ok(gunSpec('carbine', 5).parts.length > 0, 'a high tier adds a scope');
  assert.ok(gunSpec('carbine', 5).glow > gunSpec('carbine', 2).glow);
  for (let t = 1; t <= 5; t++) assert.ok(TIER_LOOK[t]);
  assert.equal(gunSpec('nonsense'), null);
  assert.equal(gunSpec('blade'), null, 'melee weapons keep their procedural models until Q.9');
});

test('the mender has no sight mount, so its tiers only change the glow', () => {
  assert.equal(gunSpec('mender', 5).parts.length, 0);
});

test('faction palettes cover both factions', () => {
  for (const f of ['aurex', 'unbound']) for (const k of ['body', 'trim', 'glass']) assert.match(GUN_PALETTE[f][k], /^#[0-9a-f]{6}$/i);
});

test('the built kit file holds every model the data names', () => {
  const file = new URL('../client/public/models/gun-kit.glb', import.meta.url);
  const buf = fs.readFileSync(file);
  assert.ok(buf.length < 2 * 1024 * 1024, 'under 2 MB');
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  const names = new Set(json.nodes.map((n) => n.name));
  for (const m of KIT_MODELS) assert.ok(names.has(m), `${m} is in gun-kit.glb`);
});

test('?procgun switch and weapon-mod tier', () => {
  assert.equal(procGunRequested('?solo&procgun'), true);
  assert.equal(procGunRequested('?procgun'), true);
  assert.equal(procGunRequested('?solo'), false);
  assert.equal(procGunRequested(''), false);
  const items = [{ base: 'mod.burst', tier: 3 }, { base: 'mod.slug', tier: 5 }, { base: 'armor.plate', tier: 5 }, null];
  assert.equal(weaponTier(items, 'carbine', getBase), 3);
  assert.equal(weaponTier(items, 'scatter', getBase), 5);
  assert.equal(weaponTier(items, 'rail', getBase), 1);
  assert.equal(weaponTier(undefined, 'rail', getBase), 1);
});
