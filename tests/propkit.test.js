// Q.10 props kit: every prop type and pickup kind maps to a model of the pack or to the procedural fallback, the sizing and
// placement helpers are pure and seed-deterministic, the outposts stay deterministic with and without the kit, and the shipped
// model file is a small valid GLB holding every model the data names. Look only: nothing here touches the simulation.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { generateMap } from '../shared/game/map.js';
import { PROPKIT, KIT_MODELS, referencedModels } from '../client/src/propkit-data.js';
import { PROPS } from '../client/src/props-data.js';
import { lootModel, effectModel, fitScale, sizeScale, heightScale, outpostCrateModel, crateTurn, outpostExtras, procPropsRequested, pickEntry } from '../client/src/propkit-logic.js';

const names = new Set(KIT_MODELS.map((m) => m.name));

test('every loot crate kind maps to a kit model or explicitly to the procedural crate', () => {
  for (const kind of Object.keys(PROPS.crates)) {
    assert.ok(kind in PROPKIT.loot, `${kind} is listed in PROPKIT.loot`);
    const slot = lootModel(kind);
    if (slot === null) continue;   // procedural fallback (the backpack has no model in the pack)
    assert.ok(names.has(slot.model), `${kind} -> ${slot.model} is baked into the kit`);
    assert.ok(slot.size > 0.3 && slot.size < 3, `${kind} size ${slot.size} m is sane`);
  }
  assert.equal(lootModel('backpack'), null);
  assert.equal(lootModel('nonsense'), null, 'unknown kinds fall back too');
});

test('every deployed item, flash and projectile with a kit visual maps to a baked model', () => {
  for (const base of ['utility.mine', 'utility.stim', 'utility.repair', 'grenade']) {
    const e = effectModel(base);
    assert.ok(e && names.has(e.model), `${base} -> ${e?.model}`);
  }
  assert.equal(effectModel('program.blink'), null, 'effects without a kit model keep their look');
  assert.equal(effectModel('utility.mine').ground, true);
  assert.ok(names.has(PROPKIT.reserved.keycard));
});

test('every model the data names is in KIT_MODELS and the other way round', () => {
  const ref = new Set(referencedModels());
  for (const n of ref) assert.ok(names.has(n), `${n} is referenced but not built`);
  for (const n of names) assert.ok(ref.has(n), `${n} is built but nothing uses it`);
});

test('fit and size scales: uniform, fit the box, handle empty axes', () => {
  const dims = { x: 1.5, y: 1.5, z: 1.5 };
  assert.ok(Math.abs(fitScale(dims, { x: 0.75, y: 3, z: 3 }) - 0.5) < 1e-9, 'the tightest axis rules');
  assert.ok(Math.abs(fitScale(dims, { x: 0, y: 1.5, z: 0 }) - 1) < 1e-9, 'a zero axis does not limit');
  assert.equal(fitScale(dims, { x: 0, y: 0, z: 0 }), 1);
  assert.ok(Math.abs(fitScale(dims, { x: 1.5, y: 1.5, z: 1.5 }, 0.5) - 0.5) < 1e-9);
  assert.ok(Math.abs(sizeScale({ x: 2, y: 0.5, z: 1 }, 1) - 0.5) < 1e-9, 'longest side');
  assert.ok(Math.abs(heightScale({ x: 2, y: 0.5, z: 1 }, 1) - 2) < 1e-9, 'height');
});

test('outpost crate pieces: square ones take the small models, long ones the large, same piece and u give the same model', () => {
  const sq = { hx: 0.5, hz: 0.5 }, long = { hx: 1.6, hz: 0.5 };
  for (let i = 0; i < 40; i++) {
    const u = (i + 0.5) / 40;
    assert.ok(PROPKIT.outpostCrate.square.some((e) => e.name === outpostCrateModel(sq, u)));
    assert.ok(PROPKIT.outpostCrate.long.some((e) => e.name === outpostCrateModel(long, u)));
    assert.equal(outpostCrateModel(sq, u), outpostCrateModel(sq, u));
  }
  assert.equal(crateTurn({ hx: 1, hz: 1 }), 0);
  assert.equal(crateTurn({ hx: 0.4, hz: 1 }), Math.PI / 2);
  const seen = new Set();
  for (let i = 0; i < 60; i++) seen.add(outpostCrateModel(sq, (i + 0.5) / 60));
  assert.ok(seen.size >= 2, 'the weights give variety');
  assert.equal(pickEntry(PROPKIT.outpostDrums, 0).name, PROPKIT.outpostDrums[0].name);
});

test('outpost dressing: deterministic per outpost, off every footprint, from the data lists, inside the radius', () => {
  for (const seed of [1001, 7, 42]) {
    const map = generateMap(seed);
    assert.ok(map.outposts.length > 0);
    for (const o of map.outposts) {
      const blocked = (x, z, pad) => o.pieces.some((p) => {
        const dx = x - p.x, dz = z - p.z, c = Math.cos(p.yaw), s = Math.sin(p.yaw);
        return Math.abs(dx * c - dz * s) < p.hx + pad && Math.abs(dx * s + dz * c) < p.hz + pad;
      });
      const a = outpostExtras(o, blocked), b = outpostExtras(o, blocked);
      assert.deepEqual(a, b, `${o.id} is deterministic`);
      assert.ok(a.length <= PROPKIT.outpostExtras.count[1]);
      for (const e of a) {
        assert.ok(PROPKIT.outpostExtras.list.some((l) => l.name === e.name && l.size === e.size));
        assert.ok(Math.hypot(e.x - o.x, e.z - o.z) <= PROPKIT.outpostExtras.radius + 1e-6);
        assert.ok(!blocked(e.x, e.z, PROPKIT.outpostExtras.pad - 1e-6), `${o.id} ${e.name} is off the walls`);
        assert.ok(Math.abs(e.lean) <= PROPKIT.outpostExtras.tilt + 1e-9);
      }
    }
  }
  const total = generateMap(7).outposts.reduce((n, o) => n + outpostExtras(o, () => false).length, 0);
  assert.ok(total > 0, 'some dressing is placed');
});

test('?procprops switch is read from the query string only as a whole word', () => {
  assert.ok(procPropsRequested('?solo&procprops'));
  assert.ok(procPropsRequested('?procprops'));
  assert.ok(procPropsRequested('?procprops=1&solo'));
  assert.ok(!procPropsRequested('?solo'));
  assert.ok(!procPropsRequested('?procpropsx'));
  assert.ok(!procPropsRequested(''));
  assert.ok(!procPropsRequested(undefined));
});

test('the shipped model file is small, a valid GLB and holds every model with a mesh', () => {
  const buf = fs.readFileSync(new URL('../client/public/models/props-kit.glb', import.meta.url));
  assert.ok(buf.length < 1.5 * 1024 * 1024, `props-kit.glb is ${buf.length} bytes`);
  assert.equal(buf.readUInt32LE(0), 0x46546c67, 'glTF magic');
  const json = JSON.parse(buf.subarray(20, 20 + buf.readUInt32LE(12)).toString('utf8'));
  const top = new Set(json.scenes[json.scene ?? 0].nodes.map((i) => json.nodes[i].name));
  for (const n of names) assert.ok(top.has(n), `${n} is a top-level node`);
  assert.ok(json.extensionsUsed.includes('EXT_meshopt_compression'));
  assert.ok(!json.skins, 'no rigs shipped');
  assert.ok(!(json.animations?.length), 'no animations shipped');
});

test('THREE is importable for the loader module graph (no DOM needed at import)', () => {
  assert.ok(THREE.Matrix4);
});
