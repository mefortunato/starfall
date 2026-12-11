import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findProblems, describeProblems } from '../tools/hud-audit-lib.mjs';

const box = (name, l, t, r, b) => ({ name, l, t, r, b });

test('intersecting boxes are reported with the overlap size', () => {
  const { overlaps, clipped } = findProblems([box('a', 0, 0, 100, 100), box('b', 90, 50, 200, 150)], 400, 300);
  assert.equal(overlaps.length, 1);
  assert.deepEqual([overlaps[0].a, overlaps[0].b, overlaps[0].w, overlaps[0].h], ['a', 'b', 10, 50]);
  assert.equal(clipped.length, 0);
  assert.match(describeProblems({ overlaps, clipped }, 't')[0], /^\[t\] a x b: 10x50px/);
});

test('touching edges and 1px rounding are not overlaps', () => {
  assert.equal(findProblems([box('a', 0, 0, 100, 100), box('b', 100, 0, 200, 100)], 400, 300).overlaps.length, 0);
  assert.equal(findProblems([box('a', 0, 0, 100, 100), box('b', 0, 100, 100, 200)], 400, 300).overlaps.length, 0);
  assert.equal(findProblems([box('a', 0, 0, 100, 100), box('b', 99, 99, 200, 200)], 400, 300).overlaps.length, 0);
  assert.equal(findProblems([box('a', 0, 0, 100, 100), box('b', 98, 98, 200, 200)], 400, 300).overlaps.length, 1);
});

test('separated boxes and corner-only contact do not overlap', () => {
  assert.equal(findProblems([box('a', 0, 0, 50, 50), box('b', 60, 60, 90, 90), box('c', 50, 50, 55, 55)], 400, 300).overlaps.length, 0);
});

test('boxes outside the viewport are clipped; half a pixel of slack is allowed', () => {
  const r = findProblems([box('l', -5, 10, 40, 40), box('r', 380, 10, 405, 40), box('t', 10, -0.4, 40, 40), box('b', 10, 260, 40, 300.4), box('ok', 0, 0, 400, 300)], 400, 300);
  assert.deepEqual(r.clipped.map((c) => c.name), ['l', 'r']);
  const r2 = findProblems([box('bot', 10, 260, 40, 301)], 400, 300);
  assert.equal(r2.clipped.length, 1);
  assert.match(describeProblems(r2)[0], /bot clipped by the viewport/);
});

test('no boxes, no problems', () => {
  assert.deepEqual(findProblems([], 400, 300), { overlaps: [], clipped: [] });
});
