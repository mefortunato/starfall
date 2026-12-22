// The held weapons: every weapon id has a model with places for the hands, tiers add parts, both factions have paint.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { WEAPONS } from '../shared/game/data.js';
import { RACE_IDS } from '../shared/races.js';
import { isMelee } from '../shared/game/melee-data.js';
import { getBase } from '../shared/game/items.js';
import { parseSfm } from '../client/src/soldier-kit.js';
import { shownAt, weaponMaterial } from '../client/src/arsenal.js';
import { VIEW, CARRY, WEAPON_PAINT, TIER_GLOW, PLAIN_HOLDS, KIND_OF, clampTier, procGunRequested, weaponTier } from '../client/src/arsenal-data.js';
import { gunModel } from '../client/src/viewmodel.js';

const b = zlib.gunzipSync(fs.readFileSync(new URL('../client/public/models/arsenal.sfm', import.meta.url))), file = parseSfm(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)), W = file.meta.weapons;
const len = (v) => Math.hypot(...v);

test('every weapon has a model of a real size, with a muzzle in front and a grip at the hand', () => {
  for (const id of Object.keys(WEAPONS)) {
    const M = W[id]; assert.ok(M, id);
    const p = file.get(`${id}/pos`); let lo = 9, hi = -9; for (let i = 2; i < p.length; i += 3) { lo = Math.min(lo, p[i]); hi = Math.max(hi, p[i]); }
    assert.ok(hi - lo > 0.07 && hi - lo < 1.4, `${id} is ${hi - lo} m long`);
    assert.ok(M.muzzle[2] < 0 && M.muzzle[2] > lo - 0.05, `${id} muzzle`);
    for (const h of [M.right, M.left].filter(Boolean)) { assert.ok(len(h.p) < 0.5, `${id} hold`); assert.ok(len(h.along) > 0.5 && len(h.palm) > 0.5); }
    assert.ok(VIEW[M.kind], `${id} first-person place`); assert.ok(CARRY[M.kind] || ['blade', 'throw'].includes(M.kind), `${id} carry`);
    if (M.kind === 'rifle' || M.kind === 'heavy') assert.ok(M.stock && M.left, `${id} is shouldered with both hands`);
    assert.equal(/blade|maul|ram/.test(M.kind), isMelee(id), `${id} kind`);
  }
});

test('every hold of every weapon is fitted to all eight bodies, with no finger in the weapon', () => {
  const bodies = RACE_IDS.flatMap((r) => [`${r}-m`, `${r}-f`]);
  for (const id of Object.keys(W)) for (const side of ['right', 'left']) {
    const hold = W[id][side]; if (!hold) continue;
    for (const b of bodies) {
      const f = hold.fit?.[b]; assert.ok(f, `${id} ${side} ${b}: run tools/weapons/grips.py`);
      assert.ok(f.overlap <= 2.5, `${id} ${side} ${b}: ${f.overlap} mm of skin inside`);
      assert.equal(f.joints.length, 15); assert.ok(Math.abs(Math.hypot(...f.q) - 1) < 1e-3 && len(f.at) < 0.7);
      for (const j of f.joints) assert.ok(len(j) < 2, 'a finger joint bends as far as a finger can');
    }
  }
});

test('no index points past its vertices; higher tiers show more parts; phones stay within budget', () => {
  const arrays = Object.keys(file.meta.arrays);
  for (const id of Object.keys(W)) {
    const verts = file.get(`${id}/pos`).length / 3, parts = arrays.filter((k) => k.startsWith(`${id}/idx/`));
    let total = 0;
    for (const k of parts) { const a = file.get(k); total += a.length / 3; assert.ok(a.every((v) => v < verts), k); }
    assert.ok(total < 12500, `${id} ${total} triangles`);
  }
  for (const id of ['carbine', 'pistol', 'scatter', 'rail', 'launcher']) assert.ok(arrays.some((k) => k === `${id}/idx/4`), `${id} gains parts at tier 4`);
  assert.deepEqual([shownAt(0, 1), shownAt(3, 2), shownAt(3, 3), shownAt(-3, 2), shownAt(-3, 3)], [true, false, true, true, false]);
});

test('both factions paint every class of surface, lamps brighten with tier', () => {
  for (const f of ['aurex', 'unbound']) { for (const c of file.meta.classes) assert.ok(WEAPON_PAINT[f][c], `${f} ${c}`); assert.ok(weaponMaterial(f, 1).colorNode); }
  for (let t = 2; t <= 5; t++) assert.ok(TIER_GLOW[t] > TIER_GLOW[t - 1]);
});

test('without the file the plain weapons are held and seen the same way', () => {
  for (const id of Object.keys(WEAPONS)) { const g = gunModel(id, 0); assert.ok(g.userData.holds?.right && g.userData.view && g.userData.muzzle, id); assert.equal(g.userData.holds, PLAIN_HOLDS[KIND_OF[id] || 'rifle']); }
});

test('?procgun switch and weapon-mod tier', () => {
  assert.equal(procGunRequested('?solo&procgun'), true);
  assert.equal(procGunRequested('?solo'), false);
  assert.equal(procGunRequested(''), false);
  assert.deepEqual([0, 1, 3.7, 9, 'x'].map(clampTier), [1, 1, 3, 5, 1]);
  const items = [{ base: 'mod.burst', tier: 3 }, { base: 'mod.slug', tier: 5 }, { base: 'armor.plate', tier: 5 }, null];
  assert.equal(weaponTier(items, 'carbine', getBase), 3);
  assert.equal(weaponTier(items, 'scatter', getBase), 5);
  assert.equal(weaponTier(items, 'rail', getBase), 1);
  assert.equal(weaponTier(undefined, 'rail', getBase), 1);
});
