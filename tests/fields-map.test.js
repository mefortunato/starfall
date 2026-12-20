// Control Fields on the map (P3.1, DESIGN §8.1): 3 or 5 mirrored sites with a tower, a zone and 3 pads, types from the seed,
// clear of bases, wells, nests, supply sites, outposts, camps and each other.

import test from 'node:test';
import assert from 'node:assert/strict';
import { generateMap, mapTerrain } from '../shared/game/map.js';
import { campSites } from '../shared/game/systems/camps.js';
import { FIELDS as F } from '../shared/game/fields-data.js';
import { CAMPS } from '../shared/game/camps-data.js';
import { fieldAt, fieldCountFor, fieldFlats } from '../shared/game/fields-map.js';
import { SUPPLY_SITES } from '../shared/game/loot-data.js';
import { SEA_LEVEL } from '../shared/constants.js';

// These are the open map's generator rules: maps here are drawn with lanes: false (lanes.test.js covers lane maps).

const seeds = Array.from({ length: 60 }, (_, i) => i * 7919 + 1);
const maps = new Map();
const mapOf = (seed) => { if (!maps.has(seed)) maps.set(seed, generateMap(seed, { lanes: false })); return maps.get(seed); };
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

test('fields are deterministic per seed; 3 or 5 by the seed, both sizes occur', () => {
  const sizes = { 3: 0, 5: 0 };
  for (const seed of seeds) {
    const a = generateMap(seed, { lanes: false }), b = generateMap(seed, { lanes: false });
    assert.deepEqual(a.fields, b.fields);
    assert.ok(a.fields.length === 3 || a.fields.length === 5, `seed ${seed}`);
    assert.equal(a.fields.length, fieldCountFor(seed));
    sizes[a.fields.length]++;
  }
  assert.ok(sizes[3] >= 10 && sizes[5] >= 10, JSON.stringify(sizes));
});

test('the size can be forced, and fields can be left out; a forced map keeps the same first three fields', () => {
  const seed = 7;
  const three = generateMap(seed, { lanes: false, fields: 3 }), five = generateMap(seed, { lanes: false, fields: 5 });
  assert.equal(three.fields.length, 3);
  assert.equal(five.fields.length, 5);
  assert.deepEqual(five.fields.slice(0, 3), three.fields);
  assert.deepEqual(generateMap(seed, { lanes: false, fields: false }).fields, []);
  assert.ok(!generateMap(seed, { lanes: false, fields: false }).flats.some((f) => f.id.startsWith('field')));
});

test('wells, nests and outposts keep their positions: the fields draw from a stream of their own', () => {
  for (const seed of [1, 7, 42]) {
    const a = generateMap(seed, { lanes: false, fields: false }), b = generateMap(seed, { lanes: false });
    assert.deepEqual(a.wells, b.wells);
    assert.deepEqual(a.nests, b.nests);
    assert.deepEqual(a.outposts, b.outposts);
    assert.equal(b.flats.length, a.flats.length + b.fields.length);
  }
});

test('mirrored: pairs are point reflections (pads and types too); the centre field is on the centre line', () => {
  for (const seed of seeds) {
    const m = mapOf(seed);
    const cu = Math.cos(m.angle), su = Math.sin(m.angle);
    const [centre, ...rest] = m.fields;
    assert.equal(centre.kind, 'centre');
    assert.equal(centre.side, null);
    assert.ok(Math.abs(centre.x * cu + centre.z * su) < 1e-6, `centre field off the centre line, seed ${seed}`);
    assert.ok(Math.abs(dist(centre, m.bases[0]) - dist(centre, m.bases[1])) < 1e-6);
    assert.equal(rest.length % 2, 0);
    for (let i = 0; i < rest.length; i += 2) {
      const a = rest[i], b = rest[i + 1];
      assert.equal(a.side, 0);
      assert.equal(b.side, 1);
      assert.equal(a.kind, b.kind);
      assert.equal(a.type, b.type);
      assert.equal(a.mate, b.n);
      assert.equal(b.mate, a.n);
      assert.equal(b.x, -a.x);
      assert.equal(b.z, -a.z);
      assert.ok(a.x * cu + a.z * su < 0, 'the team-0 field is on team 0\'s side');
      a.pads.forEach((p, k) => { assert.equal(b.pads[k].x, -p.x); assert.equal(b.pads[k].z, -p.z); });
    }
    assert.deepEqual(m.fields.map((f) => f.kind), m.fields.length === 5 ? ['centre', 'flank', 'flank', 'home', 'home'] : ['centre', 'flank', 'flank']);
  }
});

test('each field has a tower, a 20 m zone and 3 pads inside it, a known type and an original name', () => {
  const names = new Set();
  const types = new Set();
  for (const seed of seeds) {
    const m = mapOf(seed);
    m.fields.forEach((f, i) => {
      assert.equal(f.n, i);
      assert.equal(f.id, `f${i}`);
      assert.equal(f.radius, F.zoneRadius);
      assert.deepEqual([f.tower.x, f.tower.z], [f.x, f.z]);
      assert.equal(f.pads.length, F.pads.count);
      for (const p of f.pads) {
        assert.ok(Math.abs(dist(p, f) - F.pads.ring) < 1e-6);
        assert.ok(dist(p, f) + p.r <= f.radius, 'a pad lies inside the zone');
      }
      for (let a = 0; a < f.pads.length; a++) for (let b = a + 1; b < f.pads.length; b++) assert.ok(dist(f.pads[a], f.pads[b]) > f.pads[a].r * 2, 'pads do not overlap');
      assert.ok(F.types.includes(f.type));
      names.add(f.name); types.add(f.type);
    });
    // The pairs of a map differ in type while there are types enough.
    const t = m.fields.filter((f, i) => i === 0 || f.side === 0).map((f) => f.type);
    assert.equal(new Set(t).size, t.length, `seed ${seed}: ${t}`);
  }
  assert.equal(names.size, 5);
  assert.equal(types.size, F.types.length, 'every type turns up somewhere');
});

test('fields keep clear of bases, wells, nests, supply sites, outposts, camps and each other; on dry, level-ish ground', () => {
  for (const seed of seeds) {
    const m = mapOf(seed);
    const t = mapTerrain(m);
    const cu = Math.cos(m.angle), su = Math.sin(m.angle);
    const supply = [];
    for (const s of SUPPLY_SITES) { const x = s.u * cu - s.v * su, z = s.u * su + s.v * cu; supply.push({ x, z }, { x: -x, z: -z }); }
    const camps = campSites(m, t);
    assert.ok(camps.length >= 6, `seed ${seed} lost its camps: ${camps.length}`);
    for (const f of m.fields) {
      const near = (list, min, what) => { for (const o of list) assert.ok(dist(f, o) >= min, `seed ${seed} ${f.id}: ${what} ${dist(f, o).toFixed(0)} m < ${min}`); };
      near(m.bases, F.place.baseMin, 'base');
      near(m.wells, F.place.wellMin, 'well');
      near(m.nests, F.place.nestMin, 'nest');
      near(supply, F.place.supplyMin, 'supply site');
      near(m.outposts, F.place.outpostMin, 'outpost');
      near(camps, CAMPS.place.fieldMin, 'camp');
      near(m.fields.filter((o) => o !== f), F.place.fieldMin, 'field');
      assert.ok(Math.hypot(f.x, f.z) <= m.radius - F.place.edgeMargin);
      // The clearing is level and above the sea: the zone's rim and centre stand at the same height.
      const h0 = t.heightAt(f.x, f.z);
      assert.ok(h0 >= SEA_LEVEL + 0.5, `seed ${seed} ${f.id} under water`);
      for (let k = 0; k < 8; k++) {
        const a = k * Math.PI / 4;
        assert.ok(Math.abs(t.heightAt(f.x + Math.cos(a) * F.zoneRadius, f.z + Math.sin(a) * F.zoneRadius) - h0) < 0.01, `seed ${seed} ${f.id} zone is not level`);
      }
    }
  }
});

test('the camps are drawn after the fields: they keep clear, and a map without fields keeps its old camps', () => {
  for (const seed of [1, 7, 11, 42]) {
    const plain = generateMap(seed, { lanes: false, fields: false });
    const camps = campSites(plain, mapTerrain(plain));
    const withFields = mapOf(seed);
    const now = campSites(withFields, mapTerrain(withFields));
    assert.equal(now.length, camps.length);
    for (const c of now) for (const f of withFields.fields) assert.ok(dist(c, f) >= CAMPS.place.fieldMin);
  }
});

test('flats and fieldAt', () => {
  const m = mapOf(7);
  const flats = fieldFlats(m.fields);
  assert.equal(flats.length, m.fields.length);
  for (const fl of flats) assert.ok(m.flats.some((x) => x.id === fl.id && x.radius === F.flat.radius));
  const f = m.fields[1];
  assert.equal(fieldAt(m.fields, f.x + 5, f.z), f);
  assert.equal(fieldAt(m.fields, f.x + F.zoneRadius + 1, f.z), null);
  assert.equal(fieldAt(m.fields, f.x + F.zoneRadius + 1, f.z, 2), f);
  assert.equal(fieldAt([], 0, 0), null);
});
