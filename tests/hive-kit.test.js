import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { HIVE, HIVE_BUILD } from '../client/src/hive-kit-data.js';
import { CREATURE_MODELS } from '../client/src/creature-models-data.js';
import { VIEW } from '../client/src/aliens-view.js';
import { ALIENS } from '../shared/game/aliens-data.js';

test('vey-hive.glb: small, with a near and a far model of the planned size and a glow map', () => {
  const b = fs.readFileSync(new URL('../client/public/models/vey-hive.glb', import.meta.url));
  assert.ok(b.length < 512 * 1024, `vey-hive.glb is ${b.length} bytes`);
  const j = JSON.parse(b.slice(20, 20 + b.readUInt32LE(12)).toString());
  HIVE_BUILD.triangles.forEach((want, i) => {
    const node = j.nodes.find((n) => n.name === `hive_lod${i}`);
    assert.ok(node, `hive_lod${i} is missing`);
    const prim = j.meshes[node.mesh].primitives[0];
    assert.ok(j.accessors[prim.indices].count / 3 <= want, `hive_lod${i} is over budget`);
    for (const a of ['POSITION', 'NORMAL', 'TEXCOORD_0']) assert.ok(a in prim.attributes, `hive_lod${i} has no ${a}`);
  });
  assert.equal(j.materials.length, 1);
  assert.ok(j.materials[0].emissiveTexture, 'no glow map');
  assert.equal(j.materials[0].pbrMetallicRoughness.metallicFactor, 0);
});

test('the Broodmother is drawn as high in her hive as the match hits her', () => {
  for (const [kind, top] of Object.entries(ALIENS.broodmother.perch)) {
    const crown = VIEW.nestRadius[kind] * (HIVE.brood.rise + HIVE.brood.size * CREATURE_MODELS.broodmother.height);
    assert.ok(Math.abs(crown - top) < 0.15, `${kind}: drawn to ${crown.toFixed(2)} m, hit to ${top} m`);
  }
});

test('the loose eggs stand outside the roots', () => { assert.ok(HIVE.eggRing > HIVE.reach); });
