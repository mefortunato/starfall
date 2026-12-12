// M.2f: the built-in (fallback) rig must list its limbs in the same order as the glTF models and the locomotion solver:
// index 0 is the character's left limb at +x (the model faces +z), index 1 the right limb at -x. The solver's per-leg
// sign conventions (hip abduction, pelvis roll, which arm goes with which leg) assume it; a swapped rig stepped the
// wrong leg out and swung each arm with the leg on its own side.

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Character } from '../client/src/character.js';
import { RACE_IDS } from '../shared/races.js';

// the fallback rig is what Character builds before a model has loaded; there is no network here, so it stays
globalThis.fetch ||= async () => { throw new Error('offline'); };

const worldX = (o) => o.getWorldPosition(new THREE.Vector3()).x;

test('built-in rig: leg 0 and arm 0 are at +x (left), leg 1 and arm 1 at -x, for every race (arms follow so each arm still pairs with the opposite leg)', () => {
  for (const race of RACE_IDS) {
    const c = new Character(race, 0xffaa33, null);
    c.group.updateMatrixWorld(true);
    const { legs, arms } = c.rig;
    assert.ok(worldX(legs[0][0]) > 0.02, `${race}: leg 0 at x ${worldX(legs[0][0]).toFixed(3)}`);
    assert.ok(worldX(legs[1][0]) < -0.02, `${race}: leg 1 at x ${worldX(legs[1][0]).toFixed(3)}`);
    assert.ok(worldX(arms[0][0]) > 0.02, `${race}: arm 0 at x ${worldX(arms[0][0]).toFixed(3)}`);
    assert.ok(worldX(arms[1][0]) < -0.02, `${race}: arm 1 at x ${worldX(arms[1][0]).toFixed(3)}`);
    assert.ok(c.rigDims().hipHalf > 0.02, `${race}: hip half width`);
    c.dispose();
  }
});
