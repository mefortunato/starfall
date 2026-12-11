import test from 'node:test';
import assert from 'node:assert/strict';
import {
  rect, overlaps, viewportClass, snapDistance, boundsOf, clampRect, clampSize, snapRect, resolveOverlap,
  toAnchor, fromAnchor, sanitizeEntry, sanitizeStore, withEntry, withoutClass,
} from '../client/src/hud-windows-logic.js';
import { SNAP, WINDOWS, LAYOUT_VERSION } from '../client/src/hud-windows-data.js';
import { PANELS } from '../client/src/hud-layout-data.js';

const o = { dist: SNAP.dist, gap: SNAP.gap, reach: SNAP.reach };
const B = boundsOf(1280, 720, 6);
const win = (l, t, w, h) => ({ ...rect(l, t, w, h), kind: 'win' });

test('data: every movable panel has a window entry and the protected ones are not movable', () => {
  for (const [id, d] of Object.entries(PANELS)) assert.equal(!!d.movable, id in WINDOWS, id);
  for (const id of ['action-bar', 'vitals', 'minimap', 'target-frame', 'command-bar', 'profession-panel']) assert.ok(!PANELS[id].movable, id);
});

test('overlap: touching and gaps are not overlaps', () => {
  assert.ok(overlaps(rect(0, 0, 10, 10), rect(9, 0, 10, 10)));
  assert.ok(!overlaps(rect(0, 0, 10, 10), rect(10, 0, 10, 10)));
  assert.ok(!overlaps(rect(0, 0, 10, 10), rect(14, 0, 10, 10)));
});

test('viewport classes', () => {
  assert.equal(viewportClass(1280, 720, false), 'desktop');
  assert.equal(viewportClass(1920, 1080, true), 'desktop');
  assert.equal(viewportClass(844, 390, true), 'phone-landscape');
  assert.equal(viewportClass(390, 844, true), 'phone-portrait');
  assert.equal(viewportClass(700, 900, false), 'phone-portrait');
});

test('snap distance grows on touch', () => {
  assert.equal(snapDistance(12, false, 1.6), 12);
  assert.ok(snapDistance(12, true, 1.6) > 12);
});

test('clamp keeps a rect inside the bounds', () => {
  const c = clampRect(rect(-50, 700, 200, 100), B);
  assert.deepEqual([c.l, c.t, c.r, c.b], [6, 614, 206, 714]);
  const big = clampRect(rect(300, 300, 5000, 100), B);
  assert.equal(big.l, 6);
  const s = clampSize(2000, 9, { minW: 200, minH: 70 }, rect(100, 100, 50, 50), B);
  assert.deepEqual(s, { w: 1174, h: 70 });
});

test('a rect near another window attaches flush with the gap', () => {
  const t = win(600, 100, 200, 100);
  const r = rect(380, 110, 200, 80);        // right edge 580: 20 px left of the target... dist 12 -> no snap
  assert.equal(snapRect(r, [t], B, o).dx, 0);
  const near = rect(388, 104, 200, 80);     // right edge 588; flush wants 596 (target.l - gap): +8
  const s = snapRect(near, [t], B, o);
  assert.equal(s.dx, 8);
  assert.equal(near.r + s.dx, t.l - SNAP.gap);
  assert.equal(s.dy, -4);                   // tops align
  assert.equal(s.guides.length, 2);
  assert.deepEqual(s.targets, [t, t]);
});

test('below a window: flush on y, lefts align on x', () => {
  const t = win(100, 100, 200, 100);
  const r = rect(95, 207, 150, 60);
  const s = snapRect(r, [t], B, o);
  assert.equal(r.t + s.dy, t.b + SNAP.gap);
  assert.equal(r.l + s.dx, t.l);
});

test('far windows do not attract; reach limits the other axis', () => {
  const t = win(600, 100, 200, 100);
  const r = rect(388, 400, 200, 80);        // 200 px below: beyond reach
  assert.deepEqual([snapRect(r, [t], B, o).dx, snapRect(r, [t], B, o).dy], [0, 0]);
});

test('edges snap to the viewport and to region edges', () => {
  const s = snapRect(rect(12, 300, 100, 50), [], B, o);
  assert.equal(12 + s.dx, 6);
  const s2 = snapRect(rect(1100, 300, 170, 50), [], B, o); // right edge 1270; bounds 1274
  assert.equal(1270 + s2.dx, 1274);
  const region = { ...rect(20, 40, 400, 500), kind: 'region' };
  const s3 = snapRect(rect(26, 200, 100, 50), [region], B, o);
  assert.equal(26 + s3.dx, 20);
  const s4 = snapRect(rect(426, 200, 100, 50), [region], B, o); // a region is aligned to, never attached to
  assert.equal(s4.dx, 0);
});

test('the nearest line wins and snapping never moves further than the distance', () => {
  const a = win(100, 100, 100, 100), b = win(300, 100, 100, 100);
  const r = rect(204, 100, 90, 100); // flush after a: 204 (dx 0); before b: r wants 296 -> 294, dx 2 ; nearest is a (0)
  const s = snapRect(r, [a, b], B, o);
  assert.ok(Math.abs(s.dx) <= o.dist && Math.abs(s.dy) <= o.dist);
  assert.equal(s.dx, 0);
});

test('no snap candidates means no move and no guides', () => {
  const s = snapRect(rect(300, 300, 100, 100), [], B, o);
  assert.deepEqual([s.dx, s.dy, s.guides.length], [0, 0, 0]);
});

test('overlap resolution moves to a flush spot beside the obstacle', () => {
  const ob = win(100, 100, 200, 100);
  const r = rect(150, 120, 100, 50);
  const out = resolveOverlap(r, [ob], B, SNAP.gap);
  assert.ok(!overlaps(out, ob));
  assert.ok(Math.abs(out.l - r.l) + Math.abs(out.t - r.t) < 200);
  const clear = resolveOverlap(rect(400, 400, 50, 50), [ob], B, SNAP.gap);
  assert.deepEqual([clear.l, clear.t], [400, 400]);
});

test('overlap resolution finds a spot between several obstacles', () => {
  const obs = [win(0, 0, 1280, 300), win(0, 420, 1280, 300), win(0, 300, 600, 120)];
  const out = resolveOverlap(rect(200, 330, 150, 60), obs, B, SNAP.gap);
  assert.ok(obs.every((x) => !overlaps(out, x)), JSON.stringify(out));
});

test('anchors round-trip and keep a window on screen when the viewport changes', () => {
  const r = rect(1000, 500, 200, 100);
  const a = toAnchor(r, 1280, 720);
  assert.deepEqual([a.ax, a.ay, a.ox, a.oy], ['r', 'b', 80, 120]);
  const back = fromAnchor(a, 200, 100, 1280, 720);
  assert.deepEqual([back.l, back.t], [1000, 500]);
  const small = fromAnchor(a, 200, 100, 800, 600); // an anchored-right window follows the right edge
  assert.deepEqual([small.l, small.t], [520, 380]);
  const tl = toAnchor(rect(20, 30, 100, 50), 1280, 720);
  assert.deepEqual([tl.ax, tl.ay, tl.ox, tl.oy], ['l', 't', 20, 30]);
});

test('re-clamp after the viewport shrinks', () => {
  const a = { ax: 'l', ox: 1000, ay: 't', oy: 600 };
  const r = fromAnchor(a, 200, 100, 800, 500);
  const c = clampRect(r, boundsOf(800, 500, 6));
  assert.ok(c.r <= 794 && c.b <= 494 && c.l >= 6 && c.t >= 6);
});

test('saved layout: bad data is dropped, good data kept', () => {
  assert.deepEqual(sanitizeStore('not json').classes, {});
  assert.deepEqual(sanitizeStore(null).classes, {});
  assert.deepEqual(sanitizeEntry({ ax: 'q', ox: 1, ay: 't', oy: 2 }), null);
  assert.deepEqual(sanitizeEntry({ ax: 'l', ox: 10.4, ay: 'b', oy: 5, w: 300, h: NaN, fold: true, junk: 1 }), { ax: 'l', ox: 10, ay: 'b', oy: 5, w: 300, fold: 1 });
  const s = sanitizeStore({ v: 1, classes: { desktop: { chat: { ax: 'l', ox: 1, ay: 't', oy: 2 }, bad: 5 }, junk: 7 } });
  assert.equal(s.v, LAYOUT_VERSION);
  assert.deepEqual(Object.keys(s.classes), ['desktop']);
  assert.deepEqual(Object.keys(s.classes.desktop), ['chat']);
});

test('withEntry and withoutClass do not mutate', () => {
  const s0 = sanitizeStore(null);
  const s1 = withEntry(s0, 'desktop', 'chat', { fold: 1 });
  assert.deepEqual(s0.classes, {});
  assert.deepEqual(s1.classes.desktop.chat, { fold: 1 });
  assert.deepEqual(withEntry(s1, 'desktop', 'chat', null).classes, {});
  assert.deepEqual(withoutClass(s1, 'desktop').classes, {});
  assert.ok(s1.classes.desktop);
});
