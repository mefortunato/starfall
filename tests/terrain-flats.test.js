// Stronghold flats stay level: the wells inside a base and the nests and fields beside it sit at the base's level, so
// they raise no mound or pit on the paved pad (the pad mesh in client/src/base-pad.js assumes level ground).

import test from 'node:test';
import assert from 'node:assert/strict';
import { generateMap, mapTerrain } from '../shared/game/map.js';
import { Terrain } from '../shared/terrain.js';

// These are the open map's generator rules: maps here are drawn with lanes: false (lanes.test.js covers lane maps).

test('every base is level out to its radius, whatever sits in or beside it', () => {
  for (const seed of [1, 2, 3, 11, 1234]) {
    const t = mapTerrain(generateMap(seed, { lanes: false }));
    for (const c of t.cities.filter((f) => f.id.startsWith('base'))) {
      for (let r = 0; r < c.radius; r += 3) {
        for (let a = 0; a < 48; a++) {
          const x = c.x + Math.cos((a / 48) * Math.PI * 2) * r, z = c.z + Math.sin((a / 48) * Math.PI * 2) * r;
          assert.ok(Math.abs(t.heightAt(x, z) - c.ground) < 1e-6, `seed ${seed} ${c.id} at ${r} m`);
        }
      }
    }
  }
});

test('a flat reaching onto an earlier flat takes its level; a flat clear of it keeps its own', () => {
  const host = { id: 'base0', x: 0, z: 0, radius: 95, blend: 70 };
  const t = new Terrain(5, { flats: [host, { id: 'inside', x: 60, z: 0, radius: 9, blend: 16 },
    { id: 'beside', x: 110, z: 0, radius: 11, blend: 14 }, { id: 'away', x: 600, z: 0, radius: 11, blend: 14 }] });
  const g = (id) => t.cityGround(id);
  assert.equal(g('inside'), g('base0'));
  assert.equal(g('beside'), g('base0'));
  const alone = new Terrain(5, { flats: [{ id: 'away', x: 600, z: 0, radius: 11, blend: 14 }] });
  assert.equal(g('away'), alone.cityGround('away'));
});
