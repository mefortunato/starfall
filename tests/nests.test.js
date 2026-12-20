import test from 'node:test';
import assert from 'node:assert/strict';
import { generateMap, mapTerrain } from '../shared/game/map.js';
import { generateNests, nestPack, NESTS } from '../shared/game/nests.js';
import { SEA_LEVEL } from '../shared/constants.js';
import { SUPPLY_SITES } from '../shared/game/loot-data.js';
import { STRUCTURES } from '../shared/game/data.js';
import { mulberry32 } from '../shared/terrain.js';

// These are the open map's generator rules: maps here are drawn with lanes: false (lanes.test.js covers lane maps).

const seeds = Array.from({ length: 200 }, (_, i) => i * 7919 + 1);
const TYPES = ['skitter', 'spitter', 'carapace', 'broodmother', 'tyrant'];

test('nests are deterministic per seed and there are 7', () => {
  for (const seed of [1, 7, 42]) {
    const a = generateMap(seed, { lanes: false }), b = generateMap(seed, { lanes: false });
    assert.deepEqual(a.nests, b.nests);
    assert.equal(a.nests.length, 7);
    assert.deepEqual(a.nests.map((n) => n.kind), ['home', 'home', 'home', 'home', 'flank', 'flank', 'lair']);
    assert.deepEqual(a.nests.map((n) => n.side), [0, 0, 1, 1, 0, 1, null]);
    assert.deepEqual(a.nests.map((n) => n.id), ['n0', 'n1', 'n2', 'n3', 'n4', 'n5', 'n6']);
  }
});

test('home and flank pairs are exact mirrors through the centre', () => {
  for (const seed of seeds) {
    const { nests } = generateMap(seed, { lanes: false });
    for (const [i, j] of [[0, 2], [1, 3], [4, 5]]) {
      assert.equal(nests[j].x, -nests[i].x);
      assert.equal(nests[j].z, -nests[i].z);
    }
  }
});

test('every nest sits on dry, valid ground away from bases, wells and each other', () => {
  const supply = (map) => SUPPLY_SITES.flatMap((s) => {
    const x = s.u * Math.cos(map.angle) - s.v * Math.sin(map.angle);
    const z = s.u * Math.sin(map.angle) + s.v * Math.cos(map.angle);
    return [{ x, z }, { x: -x, z: -z }];
  });
  for (const seed of seeds) {
    const map = generateMap(seed, { lanes: false });
    const terrain = mapTerrain(map);
    const sup = supply(map);
    for (const n of map.nests) {
      assert.ok(terrain.heightAt(n.x, n.z) >= SEA_LEVEL + 1, `seed ${seed} ${n.id} in the sea`);
      assert.ok(Math.hypot(n.x, n.z) <= map.radius - 40, `seed ${seed} ${n.id} near edge`);
      for (const w of map.wells) assert.ok(Math.hypot(n.x - w.x, n.z - w.z) >= 35, `seed ${seed} ${n.id} on well`);
      for (const s of sup) assert.ok(Math.hypot(n.x - s.x, n.z - s.z) >= 20, `seed ${seed} ${n.id} on supply site`);
      for (const m of map.nests) if (m !== n) assert.ok(Math.hypot(n.x - m.x, n.z - m.z) >= 50, `seed ${seed} ${n.id}/${m.id} overlap`);
      if (n.kind !== 'lair') {
        for (const b of map.bases) {
          const d = Math.hypot(n.x - b.x, n.z - b.z);
          assert.ok(d > STRUCTURES.stronghold.territory + 10, `seed ${seed} ${n.id} inside territory`);
        }
        // Home nests stay close to their own base.
        const own = map.bases[n.side];
        if (n.kind === 'home') assert.ok(Math.hypot(n.x - own.x, n.z - own.z) < 200, `seed ${seed} ${n.id} far from its base`);
      }
      // A flat was added for it.
      const f = map.flats.find((c) => c.id === `nest${n.id}`);
      assert.ok(f && f.x === n.x && f.z === n.z && f.radius > 0 && f.blend > 0);
      // The clearing is level.
      let lo = Infinity, hi = -Infinity;
      for (let k = 0; k < 8; k++) {
        const a = k * Math.PI / 4, h = terrain.heightAt(n.x + Math.cos(a) * f.radius * 0.8, n.z + Math.sin(a) * f.radius * 0.8);
        lo = Math.min(lo, h); hi = Math.max(hi, h);
      }
      assert.ok(hi - lo < 0.5, `seed ${seed} ${n.id} clearing not flat`);
    }
    assert.equal(map.nests[6].kind, 'lair');
    assert.ok(Math.hypot(map.nests[6].x, map.nests[6].z) < NESTS.place.maxRadius + NESTS.jitter.u * 2);
  }
});

test('wells are unchanged by nest generation', () => {
  for (const seed of [1, 7, 11, 99]) {
    const map = generateMap(seed, { lanes: false });
    // Re-derive the wells the way generateMap did before nests existed.
    const rnd = mulberry32(seed ^ 0x5eed);
    const angle = rnd() * Math.PI * 2;
    const layout = [[-292, 52], [-238, -118], [-150, 158], [-60, -40], [0, 185]];
    const wells = [];
    for (const [u0, v0] of layout) {
      const u = u0 + (rnd() - 0.5) * 24, v = v0 + (rnd() - 0.5) * 30;
      const x = u * Math.cos(angle) - v * Math.sin(angle), z = u * Math.sin(angle) + v * Math.cos(angle);
      wells.push({ id: wells.length, x, z });
      wells.push({ id: wells.length, x: -x, z: -z });
    }
    assert.deepEqual(map.wells, wells);
    assert.equal(map.angle, angle);
  }
});

test('generateNests alone does not mutate the map', () => {
  const map = generateMap(5, { lanes: false });
  const { nests, ...rest } = map;
  const before = JSON.stringify(rest);
  const again = generateNests(rest, mulberry32(1));
  assert.equal(again.length, 7);
  assert.equal(JSON.stringify(rest), before);
});

test('nestPack: kinds and threat scaling', () => {
  const count = (pack, type) => pack.find((e) => e.type === type)?.count ?? 0;
  for (const kind of ['home', 'flank', 'lair']) {
    for (let t = 1; t <= 10; t++) {
      for (const e of nestPack(kind, t)) {
        assert.ok(TYPES.includes(e.type));
        assert.ok(Number.isInteger(e.count) && e.count > 0);
      }
    }
  }
  const h1 = nestPack('home', 1), h2 = nestPack('home', 2);
  assert.equal(count(h1, 'broodmother'), 1);
  assert.ok(count(h1, 'skitter') >= 3);
  assert.equal(count(h1, 'spitter'), 0);
  assert.ok(count(h2, 'spitter') >= 1);
  assert.equal(count(nestPack('home', 10), 'carapace'), 0);

  const f3 = nestPack('flank', 3), f4 = nestPack('flank', 4);
  assert.equal(count(f3, 'broodmother'), 1);
  assert.equal(count(f3, 'carapace'), 0);
  assert.ok(count(f4, 'carapace') >= 1);
  assert.ok(count(nestPack('flank', 1), 'skitter') > count(nestPack('home', 1), 'skitter'));

  const l = nestPack('lair', 1);
  assert.equal(count(l, 'tyrant'), 1);
  assert.ok(l.length >= 3);
  assert.ok(nestPack('lair', 6).reduce((s, e) => s + e.count, 0) > l.reduce((s, e) => s + e.count, 0));
  assert.deepEqual(nestPack('nope', 1), []);
  assert.deepEqual(nestPack('home'), nestPack('home', 1));
  assert.equal(NESTS.regrowSeconds, 180);
});
