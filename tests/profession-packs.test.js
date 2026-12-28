// The item every profession wears on its back: a model and an icon for each, on every body, over every chest armour, at every level of detail.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { PROFESSION_IDS } from '../shared/game/professions-data.js';
import { RACE_IDS } from '../shared/races.js';
import { ARMOR_FAMILIES } from '../shared/game/items-data.js';
import { parseSfm, buildBody, pieceGeometry, outfit, packSpot } from '../client/src/soldier-kit.js';
import { PACK, SOLDIER } from '../client/src/soldier-data.js';
import { PROFESSION_ICONS, professionIcon } from '../client/src/prof-icons-data.js';

const dir = new URL('../client/public/models/soldier/', import.meta.url);
const files = new Map(), load = (n) => { const b = zlib.gunzipSync(fs.readFileSync(new URL(n, dir))); return parseSfm(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); };
const read = (n) => { if (!files.has(n)) files.set(n, load(n)); return files.get(n); };
const packs = read(`${PACK.family}.sfm`), bodyFile = read('body.sfm');

test('every profession has an item and an icon', () => {
  assert.deepEqual(Object.keys(packs.meta.pieces).sort(), [...PROFESSION_IDS].sort());
  assert.deepEqual(Object.keys(PROFESSION_ICONS).sort(), [...PROFESSION_IDS].sort());
  assert.match(professionIcon(PROFESSION_IDS[0]), /^<svg/);
  assert.equal(professionIcon(undefined), ''); assert.equal(professionIcon('toString'), '');
});

test('the item is an extra piece: it takes no armour slot', () => {
  const plain = outfit({ chest: { f: 'aegis', t: 2 } }), worn = outfit({ chest: { f: 'aegis', t: 2 } }, { pack: 'herald' });
  assert.deepEqual(worn.slice(0, -1), plain);
  assert.deepEqual(worn.at(-1), { slot: 'pack', piece: 'herald', family: PACK.family, tier: 1 });
});

test('the items ride on the chest bone, clear of the ground, at every level of detail', () => {
  const body = buildBody(bodyFile, 'terran-m'), bone = body.names.indexOf(PACK.bone);
  for (const id of PROFESSION_IDS) {
    const lods = pieceGeometry(body, PACK.family, id, packs);
    assert.equal(lods.length, SOLDIER.lods);
    const g = lods[0], ji = g.attributes.skinIndex, jw = g.attributes.skinWeight;
    for (let i = 0; i < ji.count; i++) { let w = 0; for (let k = 0; k < 4; k++) if (ji.getComponent(i, k) === bone) w += jw.getComponent(i, k); assert.ok(w > 0.98, `${id} bends`); }
    g.computeBoundingBox();
    assert.ok(g.boundingBox.min.y > 1.08 && g.boundingBox.max.y < 2.12, `${id}: ${g.boundingBox.min.y} to ${g.boundingBox.max.y}`);
    assert.ok(lods[2].index.count > g.index.count * 0.2, `${id} keeps its shape far away`);
  }
});

test('an item sits behind the chest armour of every family on every body', () => {
  for (const race of RACE_IDS) for (const sex of ['m', 'f']) {
    const body = buildBody(bodyFile, `${race}-${sex}`);
    for (const f of ['base', ...Object.keys(ARMOR_FAMILIES)]) {
      const [x, y, z] = packSpot(body, f, read(`${f}.sfm`)), back = PACK.back + z;
      assert.equal(x, 0); assert.ok(Math.abs(y) < 0.12, `${race}-${sex} ${f}: ${y}`);
      assert.ok(back < -0.06 && back > -0.36, `${race}-${sex} in ${f}: back at ${back}`);
    }
  }
});
