// The map on the Redeploy sheet: which destination is selected, what a map click picks, when the buttons work.
import test from 'node:test';
import assert from 'node:assert/strict';
import { selectedDestination, mapPick, canGo } from '../client/src/systems/redeploy-map.js';
import { highlightedSpawn, nearestSpawn } from '../client/src/deploy-map.js';

const opt = (id) => ({ data: { id } });
const options = [opt(4), opt(9), opt(12)];

test('the first option is selected until the player picks another', () => {
  assert.equal(selectedDestination(options, null), 4);
  assert.equal(selectedDestination(options, 9), 9);
  assert.equal(selectedDestination([], null), null);
});

test('a pick that is no longer an option falls back to the first', () => {
  assert.equal(selectedDestination(options, 77), 4);
  assert.equal(selectedDestination([opt(12)], 9), 12);
});

test('a map click selects an option but not the spawn point you stand at', () => {
  assert.equal(mapPick(options, 12), 12);
  assert.equal(mapPick(options, 1), null);
  assert.equal(mapPick(options, null), null);
});

test('canGo needs a selection, credits, no channel and no cooldown', () => {
  const ok = { channeling: false, cooldown: 0, credits: 50, cost: 40, selected: 4 };
  assert.equal(canGo(ok), true);
  assert.equal(canGo({ ...ok, channeling: true }), false);
  assert.equal(canGo({ ...ok, cooldown: 3 }), false);
  assert.equal(canGo({ ...ok, credits: 10 }), false);
  assert.equal(canGo({ ...ok, selected: null }), false);
});

test('the shared deploy-map maths agree with the sheet: hover beats the pick, the click finds the nearest point', () => {
  const pts = [{ id: 1, x: 0, z: 0 }, { id: 4, x: 100, z: 0 }, { id: 9, x: 0, z: 100 }];
  assert.equal(highlightedSpawn(pts, 4, 9), 9);
  assert.equal(highlightedSpawn(pts, 4, null), 4);
  assert.equal(nearestSpawn(pts, 98, 3)?.id, 4);
});
