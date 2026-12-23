// The swing assist (client/src/swing-assist.js, DESIGN §16.9): which enemy a swing is meant for, and how gently the view follows.

import test from 'node:test';
import assert from 'node:assert/strict';
import { CONTROLS } from '../client/src/controls-data.js';
import { newSwingAssist, stepSwingAssist, pickSwingTarget, yawToward, wrap } from '../client/src/swing-assist.js';
import { unitTier } from '../shared/game/units-data.js';

const A = CONTROLS.swingAssist, DT = 1 / 60;
/** Run for s seconds with a foe `err` rad off; the view turns with what comes back. Returns the total turn. */
function run(st, s, err, over = {}) {
  let yaw = 0;
  for (let t = 0; t < s; t += DT) yaw += stepSwingAssist(st, DT, { enabled: true, swing: 1, turned: 0, pick: () => 'p2', error: () => err - yaw, ...over });
  return yaw;
}

test('yawToward faces the point (forward is -sin, -cos)', () => {
  assert.ok(Math.abs(yawToward(0, 0, 0, -5)) < 1e-9);
  assert.ok(Math.abs(yawToward(0, 0, -5, 0) - Math.PI / 2) < 1e-9);
  assert.ok(Math.abs(wrap(3 * Math.PI) - Math.PI) < 1e-9 || Math.abs(wrap(3 * Math.PI) + Math.PI) < 1e-9);
});

test('the enemy a swing is meant for: in front, about in reach and in sight, the closest to the middle of the view', () => {
  const me = { x: 0, y: 0, z: 0, yaw: 0 }, foe = (id, off, d) => ({ id, x: -Math.sin(off) * d, y: 0, z: -Math.cos(off) * d, radius: 0.4 });
  assert.equal(pickSwingTarget(me, [foe('a', 0.5, 2), foe('b', -0.2, 3), foe('c', 0, 9)], 3.4), 'b');
  assert.equal(pickSwingTarget(me, [foe('a', Math.PI, 2), foe('b', A.cone + 0.05, 2)], 3.4), null, 'behind or beside me: no');
  assert.equal(pickSwingTarget(me, [foe('a', 0, 3.4 + A.slack + 0.6)], 3.4), null, 'too far');
  assert.equal(pickSwingTarget(me, [foe('a', 0.5, 2), foe('b', 0, 3)], 3.4, (e) => e.id !== 'b'), 'a', 'a wall in between');
});

test('the view leans toward the foe at a gentle rate, either way, and leaves a small error alone', () => {
  const left = run(newSwingAssist(), 0.3, 0.8), right = run(newSwingAssist(), 0.3, -0.8);
  assert.ok(left > 0.2 && left <= A.rate * 0.33, `${left}`);
  assert.ok(Math.abs(left + right) < 1e-9);
  assert.equal(run(newSwingAssist(), 0.5, A.dead * 0.9), 0);
  assert.ok(Math.abs(run(newSwingAssist(), 2, 0.5) - (0.5 - A.dead)) < 0.01, 'it never overshoots');
});

test('no swing, the option off, or nobody there: the view is mine', () => {
  assert.equal(run(newSwingAssist(), 1, 0.5, { swing: null }), 0);
  assert.equal(run(newSwingAssist(), 1, 0.5, { enabled: false }), 0);
  assert.equal(run(newSwingAssist(), 1, 0.5, { pick: () => null }), 0);
  assert.equal(run(newSwingAssist(), 1, 0.5, { error: () => null }), 0);
});

test('a foe who gets past me is not followed for the rest of that swing; the next swing looks again', () => {
  const s = newSwingAssist();
  assert.ok(run(s, 0.1, 0.5) > 0);
  assert.equal(run(s, 0.1, 2.5), 0);
  assert.equal(run(s, 0.1, 0.5), 0, 'the same swing');
  assert.ok(run(s, 0.1, 0.5, { swing: 2 }) > 0);
});

test('pulling the mouse the other way stops it for a moment; turning toward the foe does not', () => {
  const s = newSwingAssist();
  assert.equal(run(s, 0.1, 0.5, { turned: -0.02 }), 0);
  assert.equal(run(s, A.rest * 0.5, 0.5), 0, 'still resting');
  assert.ok(run(s, A.rest, 0.5) > 0);
  assert.ok(run(newSwingAssist(), 0.1, 0.5, { turned: 0.02 }) > 0);
});

test('mild: over a whole windup the view turns less than an eighth of a circle, for every unit', () => {
  for (let tier = 1; tier <= 3; tier++) {
    const light = unitTier(tier).swings.light;
    assert.ok(A.rate * light.windup < Math.PI / 4 + 0.01, `tier ${tier} turns ${A.rate * light.windup} rad`);
  }
});
