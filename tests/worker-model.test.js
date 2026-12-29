// The hired worker's look (client/src/worker-model.js) without its model file: the built-in figure plays every state and can be thrown away.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWorker } from '../client/src/worker-model.js';
import { WORKER_STATES, WS } from '../shared/game/workers-data.js';

test('the built-in worker: every state animates, ore shows only on the way home, the arms work at a seam and a site', () => {
  const m = buildWorker('#ffcf5a'), arms = [];
  assert.equal(m.kit, null);
  m.root.traverse((o) => { if (o.type === 'Group' && Math.abs(o.position.x) === 0.42) arms.push(o); });
  let ore = null; m.root.traverse((o) => { if (o.geometry?.type === 'OctahedronGeometry') ore = o; });
  for (const [state] of WORKER_STATES.entries()) {
    m.animate({ dt: 0.05, t: 1, num: 1, state, speed: 0, top: 6.4, hurt: 0, rate: 'full' });
    assert.equal(ore.visible, state === WS.DELIVER || state === WS.FLEE);
    assert.equal(arms[0].rotation.x < -0.5, [WS.GATHER, WS.BUILD, WS.REPAIR].includes(state));
  }
  assert.equal(m.die(0.5), false);
  m.dispose();
});
