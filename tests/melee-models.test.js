import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { WEAPONS } from '../shared/game/data.js';
import { isMelee } from '../shared/game/melee-data.js';
import { WEAPON_MODELS, MODEL_SOCKETS, MELEE_TIER_LOOK, MELEE_KIT_MODELS, MELEE_PALETTE, ROLE_GLOW } from '../client/src/melee-models-data.js';
import { meleeSpec, meleeModelFor, meleeModelsOf, procMeleeRequested, roleIntensity } from '../client/src/melee-models-logic.js';
import { gunSpec } from '../client/src/weapon-models-logic.js';

const melee = Object.keys(WEAPONS).filter(isMelee);

test('every melee weapon id has a model entry with sockets and a known role per material', () => {
  assert.deepEqual([...melee].sort(), Object.keys(WEAPON_MODELS).sort());
  for (const id of melee) {
    for (const model of meleeModelsOf(id)) {
      const s = MODEL_SOCKETS[model];
      assert.ok(s, `${model} has sockets`);
      assert.ok(s.tip[1] > s.grip[1], `${model}: the tip is beyond the grip`);
      for (const role of Object.values(s.mats)) assert.ok(role in ROLE_GLOW, `${model}: role ${role}`);
    }
  }
});

test('tiers resolve, clamp, and upgrades swap the model and brighten the glow', () => {
  for (const id of melee) {
    for (let t = 1; t <= 5; t++) {
      const spec = meleeSpec(id, t);
      assert.ok(spec, `${id} tier ${t}`);
      assert.equal(spec.tier, t);
      assert.ok(MELEE_KIT_MODELS.includes(spec.model));
    }
    assert.equal(meleeModelFor(id, 0), meleeModelFor(id, 1));
    assert.equal(meleeModelFor(id, 9), meleeModelFor(id, 5));
    assert.notEqual(meleeModelFor(id, 1), meleeModelFor(id, 4), `${id}: a high tier swaps the model`);
  }
  assert.ok(meleeSpec('blade', 5).glow > meleeSpec('blade', 2).glow);
  assert.ok(roleIntensity('blade', 1.2) > roleIntensity('blade', 0));
  assert.equal(roleIntensity('steel', 1.2), 0);
  for (let t = 1; t <= 5; t++) assert.ok(MELEE_TIER_LOOK[t]);
});

test('guns and melee models do not overlap', () => {
  assert.equal(meleeSpec('carbine'), null);
  assert.equal(meleeSpec('nonsense'), null);
  for (const id of melee) assert.equal(gunSpec(id), null);
});

test('faction palettes cover both factions', () => {
  for (const f of ['aurex', 'unbound']) for (const k of ['steel', 'edge', 'dark', 'grip', 'trim', 'core']) assert.match(MELEE_PALETTE[f][k], /^#[0-9a-f]{6}$/i);
});

test('the built kit file holds every model the data names', () => {
  const buf = fs.readFileSync(new URL('../client/public/models/melee-kit.glb', import.meta.url));
  assert.ok(buf.length < 1024 * 1024, 'under 1 MB');
  const json = JSON.parse(buf.subarray(20, 20 + buf.readUInt32LE(12)).toString('utf8'));
  const names = new Set(json.nodes.map((n) => n.name));
  for (const m of MELEE_KIT_MODELS) assert.ok(names.has(m), `${m} is in melee-kit.glb`);
  const mats = new Set(json.materials.map((m) => m.name));
  for (const s of Object.values(MODEL_SOCKETS)) for (const k of Object.keys(s.mats)) assert.ok(mats.has(k), `material ${k}`);
});

test('?procmelee switch', () => {
  assert.equal(procMeleeRequested('?solo&procmelee'), true);
  assert.equal(procMeleeRequested('?procmelee'), true);
  assert.equal(procMeleeRequested('?solo'), false);
  assert.equal(procMeleeRequested(''), false);
});
