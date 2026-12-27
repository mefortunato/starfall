// The ruined look of the outposts (client/src/outpost-ruin.js, village-kit-logic.js): drawn only, so what matters is that every client
// draws the same thing, that a landmark never looks like cover it is not, and that worn roofs keep to their building.
import test from 'node:test';
import assert from 'node:assert/strict';
import { landmark, ivyGeometry } from '../client/src/outpost-ruin.js';
import { RUIN } from '../client/src/outpost-ruin-data.js';
import { roofWear, roofFrames } from '../client/src/village-kit-logic.js';
import { OUTPOSTS } from '../shared/game/outposts-data.js';
import { generateMap } from '../shared/game/map.js';

const half = OUTPOSTS.tower.half, top = OUTPOSTS.tower.height;
const points = (list) => list.flatMap((g) => { const p = g.attributes.position, out = []; for (let i = 0; i < p.count; i++) out.push([p.getX(i), p.getY(i), p.getZ(i)]); return out; });

test('every landmark is the same for every client, tall enough to see and light enough to draw', () => {
  for (const kind of RUIN.landmarks) {
    const a = [], b = [], m = landmark(kind, half, top, 0, 5, a), n = landmark(kind, half, top, 0, 5, b);
    assert.deepEqual(points(a), points(b));
    assert.deepEqual(points(m.geos), points(n.geos));
    const pts = points(a);
    assert.ok(pts.every((p) => p.every(Number.isFinite)), `${kind}: finite`);
    assert.ok(Math.max(...pts.map((p) => p[1])) > top + 4.5, `${kind} stands well over the deck`);
    assert.ok((pts.length + points(m.geos).length) / 3 < 6000, `${kind}: ${pts.length / 3} triangles`);
  }
});

test('on the deck, below head height, a landmark has only its corner posts: nothing there is solid', () => {
  for (const kind of RUIN.landmarks) {
    const a = [], m = landmark(kind, half, top, 0, 5, a);
    const mid = points(a).filter(([x, y, z]) => y > top + 0.2 && y < top + 2 && Math.max(Math.abs(x), Math.abs(z)) < half - 1);
    // the windpump's legs lean in as they rise: thin, and still outside the middle of the deck
    assert.ok(mid.every(([x, , z]) => Math.min(Math.abs(x), Math.abs(z)) > 0.9), `${kind}: the deck is clear`);
    const low = Math.min(...points(m.geos).map((p) => p[1])) + m.y;
    assert.ok(low > top + 2.1, `${kind}: the moving part hangs over people's heads (${(low - top).toFixed(2)} m)`);
  }
});

test('roof wear is repeatable, equal for both halves of a pair, and inside the roof', () => {
  let holes = 0, cuts = 0;
  for (const seed of [3, 5, 8, 13]) {
    const { outposts } = generateMap(seed), n = outposts.length / 2, dims = () => ({ x: 5, y: 3, z: 5 });
    outposts.slice(0, n).forEach((o, i) => {
      assert.equal(roofFrames(o, dims).length, roofFrames(outposts[n + i], dims).length);
      o.pieces.forEach((p, k) => {
        if (!p.bld) return;
        const w = roofWear(p.bld), long = Math.max(p.bld.W, p.bld.D), short = Math.min(p.bld.W, p.bld.D);
        assert.deepEqual(w, roofWear(outposts[n + i].pieces[k].bld));
        if (p.bld.roof === 'broken') { cuts++; assert.ok(Math.abs(w.cut.z) < long / 2 && !w.holes.length); }
        for (const h of w.holes) { holes++; assert.ok(Math.abs(h.x) < short / 2 && Math.abs(h.z) < long / 2); }
      });
    });
  }
  assert.ok(holes > 0 && cuts > 0);
});

test('an ivy patch stands on the ground and hugs its wall', () => {
  const p = points([ivyGeometry()]);
  assert.equal(p.length, RUIN.ivy.leaves * 6);
  assert.ok(p.every(([, , z]) => z > 0 && z < 0.4));
});
